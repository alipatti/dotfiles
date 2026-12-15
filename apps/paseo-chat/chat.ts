#!/usr/bin/env node
import { isKeyRelease, matchesKey } from "@earendil-works/pi-tui"
import type { PaseoAgentHandle, PaseoAgentTimelineEvent } from "@getpaseo/client"
import { keys, provider } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { color } from "./style.ts"
import { watchSubagents, type Subagent } from "./subagents.ts"
import { ToolGroup, type Tool } from "./tools.ts"
import { activity, completed, editor, message, refreshStatus, reply, Spinner, transcript, ui, userMessage } from "./ui.ts"

let agent: PaseoAgentHandle | undefined
let spinner: Spinner | undefined
let append: ReturnType<typeof reply> | undefined
let interrupted = false
let context: number | undefined
let model = provider.split("/")[1]
let started = 0
let latestTools: ToolGroup | undefined
const groups = new Map<string, ToolGroup>()
const childGroups = new Map<string, ToolGroup>()
const running = new Map<string, Subagent>()

function updateTool(tool: Tool | Subagent) {
  const index = tool.type === "child" ? childGroups : groups
  let group = index.get(tool.callId)
  if (!group) {
    const last = transcript.children.at(-1)
    if (last instanceof ToolGroup) {
      group = last
    } else {
      group = new ToolGroup()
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

function finish() {
  spinner?.stop()
  spinner = undefined
  append = undefined
  groups.clear()
  activity.clear()
  editor.disableSubmit = false
  ui.requestRender()
  refreshStatus(model, context)
}

function fail(error: unknown) {
  message(color.red(String(error)))
  finish()
}

function receive({ event }: PaseoAgentTimelineEvent) {
  switch (event.type) {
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
    case "permission_requested":
      spinner?.setMessage(`Open Paseo to respond · ${event.request.title ?? event.request.name}`)
      break
    case "permission_resolved":
      spinner?.setMessage("Thinking…")
      break
    case "turn_canceled":
      message(color.dim("Interrupted"))
      finish()
      break
    case "turn_completed": {
      const used = event.usage?.contextWindowUsedTokens
      const max = event.usage?.contextWindowMaxTokens
      if (used != null && max) context = 100 * used / max
      completed(started)
      finish()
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
  editor.disableSubmit = true
  interrupted = false
  started = performance.now()
  userMessage(text)
  spinner = new Spinner()
  spinner.showAgents([...running.values()])
  activity.addChild(spinner)

  if (!agent) {
    const created = await api.agents.create({ config: { provider }, cwd: process.cwd() })
    await Promise.all([
      created.timeline.subscribe(receive).ready,
      watchSubagents(created.id, running, updateTool),
    ])
    agent = created
    model = agent.runtimeInfo?.model ?? model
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
  spinner?.stop()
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
      if (agent) void daemon.cancelAgent(agent.id).catch(fail)
    } else {
      editor.setText("")
      ui.requestRender()
    }
    return { consume: true }
  }
  if (matchesKey(data, keys.exit) && !editor.getText()) {
    exit()
    return { consume: true }
  }
})

await daemon.connect()
ui.start()
refreshStatus()
daemon.subscribeConnectionStatus(state => {
  if (state.status === "disconnected") {
    exit()
    console.error("Paseo disconnected", state.reason)
  }
})
