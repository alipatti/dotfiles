#!/usr/bin/env node
import { isKeyRelease, Loader, matchesKey } from "@earendil-works/pi-tui"
import type { PaseoAgentHandle, PaseoAgentTimelineEvent } from "@getpaseo/client"
import { keys, provider } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { activity, color, editor, message, refreshStatus, reply, ui } from "./ui.ts"

let agent: PaseoAgentHandle | undefined
let spinner: Loader | undefined
let append: ReturnType<typeof reply> | undefined
let interrupted = false
let context: number | undefined
let model = provider.split("/")[1]

function finish() {
  spinner?.stop()
  spinner = undefined
  append = undefined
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
        append ??= reply()
        append(item.text)
      } else if (item.type === "tool_call") {
        append = undefined
        if (item.status === "running") {
          spinner?.setMessage(item.name)
        } else {
          const style = item.status === "failed" ? color.red : color.dim
          message(style(`  ↳ ${item.name} · ${item.status}`))
          spinner?.setMessage("Thinking…")
        }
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
  message(color.cyan.bold("❯ ") + text)
  spinner = new Loader(ui, color.yellow, color.dim, "Thinking…")
  activity.addChild(spinner)

  if (!agent) {
    const created = await api.agents.create({ config: { provider }, cwd: process.cwd() })
    await created.timeline.subscribe(receive).ready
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
  if (isKeyRelease(data)) return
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
