#!/usr/bin/env node
import { isKeyRelease, matchesKey } from "@earendil-works/pi-tui"
import type { PaseoAgentHandle, PaseoAgentTimelineEvent } from "@getpaseo/client"
import { keys, provider } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { Permission } from "./permissions.ts"
import { color } from "./style.ts"
import { watchSubagents, type Subagent } from "./subagents.ts"
import { ToolGroup, type Tool } from "./tools.ts"
import { activity, completed, composer, editor, message, reply, Spinner, status, transcript, ui, userMessage } from "./ui.ts"

let agent: PaseoAgentHandle | undefined
let spinner: Spinner | undefined
let append: ReturnType<typeof reply> | undefined
let interrupted = false
let started = 0
let latestTools: ToolGroup | undefined
const groups = new Map<string, ToolGroup>()
const childGroups = new Map<string, ToolGroup>()
const running = new Map<string, Subagent>()
const permissions = new Map<string, Permission>()

function showActivity() {
  activity.clear()
  const next = permissions.values().next().value
  composer.clear()
  if (!next?.form) composer.addChild(editor)
  editor.disableSubmit = Boolean(spinner || next)
  if (next) {
    spinner?.hide()
    activity.addChild(next)
  } else if (spinner) {
    spinner.start()
    activity.addChild(spinner)
  }
  ui.requestRender()
}

function resolvePermission(id: string) {
  if (permissions.delete(id)) showActivity()
}

function updateTool(tool: Tool | Subagent) {
  const index = tool.type === "child" ? childGroups : groups
  let group = index.get(tool.callId)
  if (!group) {
    const last = transcript.children.at(-1)
    if (last instanceof ToolGroup) {
      group = last
    } else {
      group = new ToolGroup(() => ui.requestRender())
      transcript.addChild(group)
      latestTools = group
    }
    index.set(tool.callId, group)
    append = undefined
  }
  group.update(tool)
  if (tool.type === "child") {
    spinner?.showAgents([...running.values()])
  } else {
    spinner?.setMessage(tool.status === "running" ? tool.name : "Thinking…")
  }
  ui.requestRender()
}

function startTurn() {
  interrupted = false
  started = performance.now()
  spinner = new Spinner()
  spinner.showAgents([...running.values()])
  showActivity()
}

function finish(completedTurn = false) {
  spinner?.hide()
  spinner = undefined
  append = undefined
  groups.clear()
  // codex requests plan approval immediately before completing the planning turn.
  if (!completedTurn) permissions.clear()
  showActivity()
  void status.refreshPrompt()
}

function fail(error: unknown) {
  message(color.red(String(error)))
  finish()
}

function receive({ agentId, event }: PaseoAgentTimelineEvent) {
  switch (event.type) {
    case "turn_started":
      // approving a plan can start a follow-up without a local submission.
      if (!spinner) startTurn()
      break
    case "timeline": {
      const item = event.item
      if (item.type === "assistant_message" && item.text) {
        // paseo prefixes a new codex message with a markdown rule.
        const text = item.text.replace(/^\n\n---\n\n/, "")
        if (text !== item.text) append = undefined
        if (text) {
          append ??= reply()
          append(text)
        }
      } else if (item.type === "tool_call") {
        // codex also labels wait and control calls as sub_agent. count real
        // children from the provider feed and keep failed actions visible.
        if (item.detail.type !== "sub_agent" || item.status === "failed") updateTool(item)
      }
      break
    }
    case "permission_requested": {
      const { request } = event
      if (permissions.has(request.id) || interrupted) break
      const panel = new Permission(request, async response => {
        if (permissions.get(request.id) !== panel) return
        await daemon.respondToPermissionAndWait(agentId, request.id, response)
        resolvePermission(request.id)
      }, () => ui.requestRender())
      permissions.set(request.id, panel)
      showActivity()
      break
    }
    case "permission_resolved":
      resolvePermission(event.requestId)
      break
    case "turn_canceled":
      message(color.dim("Interrupted"))
      finish()
      break
    case "turn_completed": {
      if (event.usage) status.updateContext(event.usage)
      completed(started)
      finish(true)
      break
    }
    case "turn_failed":
    case "error":
      fail(event.error)
  }
}

async function send(text: string) {
  if (!text) return
  editor.addToHistory(text)
  userMessage(text)
  startTurn()

  if (!agent) {
    const created = await api.agents.create({ config: { provider }, cwd: process.cwd() })
    await Promise.all([
      created.timeline.subscribe(receive).ready,
      watchSubagents(created.id, running, updateTool),
    ])
    agent = created
    status.watch(agent.id)
  }
  if (interrupted) {
    message(color.dim("Interrupted"))
    finish()
    return
  }
  await agent.send(text)
}

editor.onSubmit = text => void send(text).catch(fail)

function exit() {
  spinner?.hide()
  for (const group of new Set(childGroups.values())) group.dispose()
  status.stop()
  ui.stop()
  void daemon.close()
}

ui.addInputListener(data => {
  if (ui.handleClick(data)) return { consume: true }
  if (isKeyRelease(data)) return
  if (matchesKey(data, keys.toggleTools)) {
    latestTools?.toggle()
    ui.requestRender()
    return { consume: true }
  }
  if (matchesKey(data, keys.interrupt)) {
    if (spinner) {
      interrupted = true
      permissions.clear()
      showActivity()
      if (agent) void daemon.cancelAgent(agent.id).catch(fail)
    } else if (!permissions.size) {
      editor.setText("")
      ui.requestRender()
    }
    return { consume: true }
  }
  if (permissions.values().next().value?.handleKey(data)) return { consume: true }
  if (matchesKey(data, keys.exit) && !editor.getText()) {
    exit()
    return { consume: true }
  }
})

await daemon.connect()
ui.start()
status.start()
daemon.subscribeConnectionStatus(state => {
  if (state.status === "disconnected") {
    exit()
    console.error("Paseo disconnected", state.reason)
  }
})
