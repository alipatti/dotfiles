#!/usr/bin/env node
import { isKeyRelease, isKeyRepeat, matchesKey, stripTerminalSequences } from "@earendil-works/pi-tui"
import type { PaseoAgentHandle, PaseoAgentTimelineEvent } from "@getpaseo/client"
import { clipboard } from "./clipboard.ts"
import { initialModel, keys } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { ModelPicker } from "./model.ts"
import { Permission } from "./permissions.ts"
import { color } from "./style.ts"
import { watchSubagents, type Subagent } from "./subagents.ts"
import { ToolGroup, type Tool } from "./tools.ts"
import { activity, completed, composer, editor, message, reply, Spinner, status, transcript, ui, userMessage } from "./ui.ts"

let agent: PaseoAgentHandle | undefined
let currentProvider: string | undefined
let model = initialModel
let picker: ModelPicker | undefined
let unsubscribe: (() => void) | undefined
let spinner: Spinner | undefined
let append: ReturnType<typeof reply> | undefined
let interrupted = false
let started = 0
let latestTools: ToolGroup | undefined
const groups = new Map<string, ToolGroup>()
const childGroups = new Map<string, ToolGroup>()
const running = new Map<string, Subagent>()
const permissions = new Map<string, Permission>()
let pasting = false

async function pasteImage() {
  pasting = true
  try {
    editor.insertImage(await clipboard.readImage())
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    message(color.red(`Image paste failed: ${stripTerminalSequences(reason)}`))
  } finally {
    pasting = false
    ui.requestRender()
  }
}

function showActivity() {
  activity.clear()
  const next = permissions.values().next().value
  composer.clear()
  if (!next?.form) composer.addChild(editor)
  editor.disableSubmit = Boolean(spinner || next || picker)
  if (next) {
    spinner?.hide()
    activity.addChild(next)
  } else if (picker) {
    activity.addChild(picker)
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
      } else if (item.type === "compaction") {
        append = undefined
        if (item.status === "completed") message(color.dim("✻ Context compacted"))
        else spinner?.setMessage("Compacting context…")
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

function target() {
  return model.provider + "/" + model.model
}

function clearChat() {
  unsubscribe?.()
  unsubscribe = undefined
  agent = undefined
  currentProvider = undefined
  latestTools = undefined
  append = undefined
  for (const group of new Set(childGroups.values())) group.dispose()
  groups.clear()
  childGroups.clear()
  running.clear()
  transcript.clear()
  editor.clearDraft()
  status.select(model, true)
  editor.setCommandSource(model)
  ui.requestRender()
}

async function chooseModel() {
  picker = new ModelPicker()
  showActivity()
  try {
    const choice = await picker.pick(model)
    if (!choice) return
    const live = agent && currentProvider === choice.provider ? agent : undefined
    if (live) {
      const notice = await daemon.applyAgentConfig(live.id, {
        modelId: choice.model, thinkingOptionId: choice.thinkingOptionId ?? null,
      }, { expectedProvider: choice.provider })
      if (notice?.type === "error") throw new Error(notice.message)
      if (notice) message(color.yellow(notice.message))
    }
    model = choice
    editor.setCommandSource(model, live?.id)
    status.select(model)
    message(color.gray("Model · " + target() + (agent && !live ? " · switches on next message" : "")))
  } finally {
    picker = undefined
    showActivity()
  }
}

async function compact(text: string) {
  if (!agent) return message(color.gray("Nothing to compact yet"))
  if (currentProvider !== model.provider) return message(color.gray("Send a message to switch providers before compacting"))
  editor.disableSubmit = true
  try {
    const commands = await editor.completions.providerCommands()
    if (!commands.some(c => c.name === "compact")) return message(color.gray("This provider doesn't support /compact"))
    // codex handles /compact outside a turn. wait for actual turn events to start a spinner.
    userMessage(text)
    append = undefined
    await agent.send(text)
  } finally {
    showActivity()
  }
}

async function send(prompt: string) {
  const { text, images, display } = editor.takeImages(prompt)
  if (!text && !images.length) return
  if (!images.length) {
    if (text === "/clear") return clearChat()
    if (text === "/model") return chooseModel()
    if (/^\/compact(?:\s|$)/.test(text)) return compact(text)
  }
  editor.addToHistory(text)
  userMessage(display)
  startTurn()

  // agy's daemon default is full access. match the subagent preset instead.
  const modeId = model.provider === "antigravity" ? "accept-edits" : undefined
  if (!agent) {
    // seed the sidebar title now, but wait for live subscriptions before sending.
    const workspace = await api.workspaces.create({
      source: { kind: "directory", path: process.cwd() },
      firstAgentContext: { prompt: text || display },
    })
    const created = await workspace.agents.create({
      config: { provider: target(), thinkingOptionId: model.thinkingOptionId, modeId },
    })
    const timeline = created.timeline.subscribe(receive)
    try {
      await timeline.ready
      const children = await watchSubagents(created.id, running, updateTool)
      const stopStatus = status.watch(created.id)
      unsubscribe = () => {
        timeline()
        children()
        stopStatus()
      }
    } catch (error) {
      timeline()
      throw error
    }
    agent = created
    currentProvider = model.provider
    editor.setCommandSource(model, agent.id)
  }
  // paseo keeps uploaded images in the timeline for other clients.
  const attachments = []
  for (const image of images) {
    if (interrupted) break
    const { file, error } = await daemon.uploadFile({ fileName: "image.png", ...image })
    if (!file || error) throw new Error(error || "Image upload failed")
    attachments.push({ ...file, role: "image" as const })
  }
  if (interrupted) {
    message(color.dim("Interrupted"))
    finish()
    return
  }
  if (model.provider !== currentProvider) {
    await daemon.switchAgentProvider(agent.id, { ...model, modeId, text, attachments })
    currentProvider = model.provider
    editor.setCommandSource(model, agent.id)
  } else {
    await agent.send(text, attachments.length ? { attachments } : undefined)
  }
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
  if (pasting) return { consume: true }
  if (ui.handleClick(data)) return { consume: true }
  if (isKeyRelease(data)) return
  if (picker && !permissions.size) {
    picker.handleKey(data)
    return { consume: true }
  }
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
      editor.clearDraft()
      ui.requestRender()
    }
    return { consume: true }
  }
  if (permissions.values().next().value?.handleKey(data)) return { consume: true }
  if (matchesKey(data, keys.pasteImage)) {
    if (!isKeyRepeat(data)) void pasteImage()
    return { consume: true }
  }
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
