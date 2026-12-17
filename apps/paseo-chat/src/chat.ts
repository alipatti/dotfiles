#!/usr/bin/env node
import childProcess from "node:child_process"
import { isKeyRelease, isKeyRepeat, matchesKey } from "@earendil-works/pi-tui"
import type { PaseoAgentTimelineEvent } from "@getpaseo/client"
import type { AgentPermissionRequest, AgentTimelineItem } from "@getpaseo/protocol/agent-types"
import { buildAgentDeepLink } from "@getpaseo/protocol/agent-deep-link"
import { type ChatOptions, readOptions } from "./cli.ts"
import { ImagePaste } from "./clipboard.ts"
import { initialModel, keys } from "./config.ts"
import { daemon } from "./daemon.ts"
import { availableModels, ModelPicker } from "./model.ts"
import { Permission } from "./permissions.ts"
import { ChatPicker } from "./resume.ts"
import { recentHistory, Session, type SessionHandlers, target, upload } from "./session.ts"
import { clean, color } from "./style.ts"
import { activity, composer, editor, queueLines, Spinner, status, transcript, ui } from "./ui.ts"

function expansionKey(data: string) {
  if (matchesKey(data, keys.toggleTools)) return "calls"
  if (matchesKey(data, keys.toolOutput)) return "output"
  if (matchesKey(data, keys.toggleAgents)) return "agents"
}

async function findModel(id: string) {
  const model = (await availableModels()).find(m => target(m) === id)
  if (!model) throw new Error("Unknown Paseo model: " + id)
  return model
}

async function sendBackground(prompt: string, options: ChatOptions) {
  const session = new Session()
  const model = options.model ? await findModel(options.model) : undefined
  if (!options.continue) {
    const agent = await session.create(prompt, model ?? initialModel)
    return agent.send(prompt)
  }
  const chat = await new ChatPicker().pick(true)
  if (!chat) return
  const agent = session.select(chat)
  if (model) await session.configure(model)
  if (chat.activeTurn || chat.status === "running") return agent.send(prompt, { activeTurnBehavior: "steer" })
  await session.send(agent, prompt, model)
}

export async function startChat(options: ChatOptions = {}) {
  const { background, prompt = "" } = options
  let session!: Session
  let model = initialModel
  let picker: ModelPicker | ChatPicker | undefined
  let turn: ReturnType<typeof startTurn> | undefined
  let paste: ImagePaste | undefined
  let followUp: AbortController | undefined
  let refreshing: PaseoAgentTimelineEvent[] | undefined
  let withdrawing = false
  const permissions = new Map<string, Permission>()

  function warn(error: unknown) {
    if (!background) return transcript.message(color.red(clean(String(error))))
    console.error(clean(String(error)))
    process.exitCode = 1
  }

  function receiveImage(data: string) {
    try {
      const image = paste?.receive(data)
      if (!image) return
      editor.insertAttachment(image)
      ui.requestRender()
    } catch (error) {
      warn(`Image paste failed: ${error}`)
    }
    paste = undefined
  }

  function showActivity() {
    const next = permissions.values().next().value
    composer.clear()
    if (!next?.form && !(picker instanceof ChatPicker)) {
      composer.addChild({ render: width => queueLines(session.queue, width), invalidate() {} })
      composer.addChild(editor)
    }
    editor.disableSubmit = Boolean(turn?.preparation || refreshing || followUp || withdrawing || next || picker)
    activity.clear()
    const panel = next ?? picker ?? turn?.spinner
    if (panel) activity.addChild(panel)
    if (turn) {
      if (panel === turn.spinner) turn.spinner.start()
      else turn.spinner.stop()
    }
    ui.requestRender()
  }

  function resolvePermission(id: string) {
    if (permissions.delete(id)) showActivity()
  }

  function startTurn(preparation?: AbortController) {
    const spinner = new Spinner()
    spinner.showAgents(session.running.values())
    const current = { spinner, started: performance.now(), preparation, canceling: false }
    turn = current
    showActivity()
    return current
  }

  function finish(success = false) {
    turn?.spinner.stop()
    turn = undefined
    transcript.endTurn()
    // codex requests plan approval immediately before completing the planning turn.
    if (!success) permissions.clear()
    showActivity()
    void status.refreshPrompt()
  }

  async function interrupt() {
    const current = turn
    if (paste) {
      paste = undefined
      return
    }
    // an image upload must not restart the conversation after a stop.
    followUp?.abort()
    if (!current) {
      if (!permissions.size) editor.clearDraft()
    } else if (current.preparation) {
      current.spinner.setMessage("Interrupting…")
      current.preparation.abort()
    } else if (session.agent && !current.canceling) {
      current.canceling = true
      try {
        // keep the current prompt until paseo reports the turn has ended.
        await daemon.cancelAgent(session.agent.id)
      } catch (error) {
        if (current === turn) warn(error)
      } finally {
        current.canceling = false
      }
    }
    ui.requestRender()
  }

  function showItem(item: AgentTimelineItem) {
    if (item.type === "user_message") {
      transcript.userMessage(item.text || "[Image]", item.clientMessageId ?? item.messageId)
    } else if (item.type === "assistant_message") {
      transcript.assistant(item.text, item.messageId)
    } else if (item.type === "compaction") {
      transcript.endTurn()
      if (item.status === "completed") transcript.message(color.dim("✻ Context compacted"))
      else turn?.spinner.setMessage("Compacting context…")
    } else if (item.type === "tool_call") {
      // the provider feed already includes the actual children.
      if (item.detail.type === "sub_agent" && item.status !== "failed") return
      transcript.tool(item)
      turn?.spinner.setMessage(item.status === "running" ? clean(item.name) : "Thinking…")
    }
  }

  function requestPermission(agentId: string, request: AgentPermissionRequest) {
    if (permissions.has(request.id)) return
    const panel = new Permission(request, async response => {
      if (permissions.get(request.id) !== panel) return
      await daemon.respondToPermissionAndWait(agentId, request.id, response)
      if (permissions.get(request.id) === panel) resolvePermission(request.id)
    }, () => ui.requestRender())
    permissions.set(request.id, panel)
    showActivity()
  }

  async function refreshHistory() {
    const agent = session.agent
    if (!agent) return
    const pending: PaseoAgentTimelineEvent[] = []
    refreshing = pending
    showActivity()
    try {
      const history = await recentHistory(agent)
      if (session.agent !== agent) return
      refreshing = undefined
      transcript.clear()
      showHistory(history, pending)
      showActivity()
    } catch (error) {
      if (session.agent === agent) exit(error)
    }
  }

  function receive(message: PaseoAgentTimelineEvent) {
    if (refreshing) {
      refreshing.push(message)
      return
    }
    const { agentId, event } = message
    switch (event.type) {
      case "replacement":
      case "rewind":
      case "subscription_restored":
        void refreshHistory()
        break
      case "turn_started":
        // approving a plan can start a follow-up without a local submission.
        if (!turn) startTurn()
        break
      case "timeline":
        showItem(event.item)
        break
      case "permission_requested":
        requestPermission(agentId, event.request)
        break
      case "permission_resolved":
        resolvePermission(event.requestId)
        break
      case "turn_canceled":
        transcript.message(color.dim("Interrupted"))
        finish()
        break
      case "turn_completed":
        if (event.usage) status.updateContext(event.usage)
        if (turn) transcript.completed(turn.started)
        finish(true)
        break
      case "turn_failed":
        warn(event.error)
        finish()
        break
      case "error":
        // the sdk releases failed timeline subscriptions.
        exit(event.error)
    }
  }

  function clearChat(next = new Session()) {
    paste = undefined
    refreshing = undefined
    turn?.spinner.stop()
    turn = undefined
    permissions.clear()
    session?.close()
    session = next
    transcript.clear()
    editor.clearDraft()
    status.select(model, true)
    editor.setCommandSource(model, session.agent?.id)
    ui.requestRender()
  }

  const handlers: SessionHandlers = {
    receive, warn, watch: id => status.watch(id), redraw: () => ui.requestRender(),
    child(child) {
      transcript.tool(child)
      turn?.spinner.showAgents(session.running.values())
    },
  }

  function showHistory(
    history: Awaited<ReturnType<typeof recentHistory>>,
    pending: PaseoAgentTimelineEvent[],
    chat = history.agent,
  ) {
    if (history.hasOlder) transcript.message(color.dim("Showing recent turns"))
    for (const { item } of history.entries) {
      if (item.type === "user_message") transcript.endTurn()
      showItem(item)
    }
    if (chat) {
      status.updateContext(chat.lastUsage)
      permissions.clear()
      if (chat.status === "running" || chat.activeTurn) {
        if (!turn) startTurn()
      } else {
        turn?.spinner.stop()
        turn = undefined
        transcript.endTurn()
      }
      for (const request of chat.pendingPermissions) requestPermission(chat.id, request)
    }
    const cursor = history.endCursor
    for (const event of pending) {
      if ("seq" in event && event.seq != null && cursor && event.epoch === cursor.epoch && event.seq <= cursor.seq) continue
      receive(event)
    }
    for (const child of session.running.values()) transcript.tool(child)
  }

  async function resume(latest = false) {
    const menu = new ChatPicker()
    picker = menu
    if (!latest) ui.removeChild(status)
    showActivity()
    try {
      const choice = await menu.pick(latest, session.agent?.id)
      if (!choice) return
      const next = new Session()
      // subscribe before reading history so a running reply can't slip through the gap.
      const pending: PaseoAgentTimelineEvent[] = []
      const history = await next.resume(choice, menu.signal, {
        ...handlers,
        receive: event => session === next ? receive(event) : pending.push(event),
        child: child => { if (session === next) handlers.child(child) },
      })
      const chat = history.agent ?? choice
      model = {
        provider: chat.provider, model: chat.runtimeInfo?.model ?? chat.model ?? "default",
        thinkingOptionId: chat.effectiveThinkingOptionId ?? chat.thinkingOptionId ?? undefined,
      }
      clearChat(next)
      showHistory(history, pending, chat)
    } catch (error) {
      if (!menu.signal.aborted) warn(error)
    } finally {
      if (!latest) ui.addChild(status)
      picker = undefined
      showActivity()
    }
  }

  async function chooseModel(id?: string) {
    editor.disableSubmit = true
    try {
      let choice
      if (id) choice = await findModel(id)
      else {
        picker = new ModelPicker()
        showActivity()
        choice = await picker.pick(model)
      }
      if (!choice) return
      const notice = await session.configure(choice)
      if (notice) transcript.message(color.yellow(clean(notice)))
      const live = session.provider === choice.provider ? session.agent : undefined
      model = choice
      editor.setCommandSource(model, live?.id)
      status.select(model)
      transcript.message(color.gray("Model · " + target(model) + (session.agent && !live ? " · switches on next message" : "")))
      return true
    } finally {
      picker = undefined
      showActivity()
    }
  }

  async function archive() {
    editor.disableSubmit = true
    try {
      await session.archive()
      clearChat()
    } finally {
      showActivity()
    }
  }

  async function compact(text: string) {
    if (!session.agent) return transcript.message(color.gray("Nothing to compact yet"))
    if (session.provider !== model.provider) return transcript.message(color.gray("Send a message to switch providers before compacting"))
    editor.disableSubmit = true
    try {
      const commands = await editor.completions.providerCommands()
      if (!commands.some(c => c.name === "compact")) return transcript.message(color.gray("This provider doesn't support /compact"))
      // codex handles /compact outside a turn.
      const messageId = crypto.randomUUID()
      transcript.userMessage(text, messageId)
      await session.agent.send(text, { messageId })
    } finally {
      showActivity()
    }
  }

  async function send(prompt: string, activeTurnBehavior: "steer" | "queue" = "steer") {
    paste = undefined
    const { text, draft, display, restore } = editor.takeAttachments(prompt)
    if (!text && !draft.length) return
    if (!draft.length) {
      function whenIdle(command: () => void | Promise<unknown>) {
        if (!turn) return command()
        restore()
        return transcript.message(color.dim("Wait for the turn to finish before running this command"))
      }
      if (text === "/desktop") {
        if (!session.agent) return warn("Send a message or resume a chat first")
        const serverId = daemon.getLastServerInfoMessage()?.serverId
        if (!serverId) return warn("Missing Paseo server ID")
        const url = buildAgentDeepLink({ serverId, agentId: session.agent.id })
        if (process.env.SSH_CONNECTION || process.env.SSH_CLIENT || process.env.SSH_TTY) {
          if (!process.env.KITTY_LISTEN_ON) return
          const opener = 'if [ "$(uname)" = Darwin ]; then exec open "$1"; else exec xdg-open "$1"; fi'
          const result = childProcess.spawnSync("kitten", ["@", "run", "--", "sh", "-c", opener, "sh", url], {
            stdio: "ignore", timeout: 5000,
          })
          if (result.status !== 0) return
        } else {
          childProcess.execFileSync(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "pipe" })
        }
        return exit()
      }
      if (text === "/clear") return whenIdle(clearChat)
      if (text === "/archive") return whenIdle(archive)
      if (text === "/resume") return whenIdle(resume)
      if (text === "/model") return whenIdle(chooseModel)
      if (/^\/compact(?:\s|$)/.test(text)) return whenIdle(() => compact(text))
    }
    editor.addToHistory(text)
    if (turn && session.agent) {
      const agent = session.agent
      followUp = new AbortController()
      const { signal } = followUp
      showActivity()
      try {
        const attachments = draft.length ? await upload(draft, signal) : []
        signal.throwIfAborted()
        await agent.send(text, { activeTurnBehavior, ...(attachments.length ? { attachments } : {}) })
      } catch (error) {
        if (!followUp) return
        restore()
        if (!signal.aborted) warn(error)
      } finally {
        if (followUp) {
          followUp = undefined
          showActivity()
        }
      }
      return
    }
    const messageId = crypto.randomUUID()
    transcript.userMessage(display, messageId)
    const preparation = new AbortController()
    const current = startTurn(preparation)
    const { signal } = preparation
    try {
      let agent = session.agent
      if (!agent) {
        agent = await session.open(text || display, model, signal, handlers)
        editor.setCommandSource(model, agent.id)
      }
      const attachments = draft.length ? await upload(draft, signal) : []
      signal.throwIfAborted()
      current.preparation = undefined
      const switching = model.provider !== session.provider
      await session.send(agent, text, model, messageId, attachments)
      if (switching) editor.setCommandSource(model, agent.id)
      if (turn === current) showActivity()
    } catch (error) {
      if (turn !== current) return
      if (signal.aborted) transcript.message(color.dim("Interrupted"))
      else {
        restore()
        warn(error)
      }
      finish()
    }
  }

  async function editQueued(messageId: string) {
    const agent = session.agent
    if (!agent) return
    withdrawing = true
    showActivity()
    try {
      const result = await agent.queue.withdraw(messageId)
      if (session.agent !== agent) return
      if (!result.withdrawn) {
        return warn(result.reason === "already_dispatching" ? "Message is already sending" : "Message is no longer queued")
      }
      const { text, attachments } = result.item
      // preserve any typing that arrived while waiting for paseo.
      if (editor.getText()) editor.insertTextAtCursor("\n")
      editor.insertTextAtCursor(text)
      for (const attachment of attachments ?? []) editor.insertAttachment(attachment)
    } finally {
      withdrawing = false
      if (session.agent === agent) showActivity()
    }
  }

  function exit(error?: unknown) {
    paste = undefined
    followUp?.abort()
    followUp = undefined
    turn?.preparation?.abort()
    turn?.spinner.stop()
    turn = undefined
    session.close()
    stopInput()
    stopConnection?.()
    editor.onSubmit = undefined
    stopStatus()
    ui.stop()
    void daemon.close()
    if (error) {
      console.error("Paseo disconnected", clean(String(error)))
      if (background) process.exitCode = 1
    }
  }

  function handleKey(data: string) {
    const next = permissions.values().next().value
    const kitty = /^\x1b\]paseo;(calls|output|agents);(\d{1,9})\x07$/.exec(data)
    const action = kitty?.[1] ?? expansionKey(data)
    if (data.startsWith("\x1b]5522;")) receiveImage(data)
    else if (picker && !next) picker.handleKey(data)
    else if (action) {
      ui.keepPosition(transcript, Number(kitty?.[2] ?? 0), () => {
        if (action === "calls" || action === "output") transcript.toggle(action)
        else if (turn) {
          turn.spinner.expanded = !turn.spinner.expanded
          ui.requestRender()
        }
      })
    } else if (matchesKey(data, keys.interrupt)) void interrupt()
    else if (next?.handleKey(data)) return true
    else if (matchesKey(data, "up") && !editor.getText() && !editor.isShowingAutocomplete()) {
      const item = session.queue?.items.findLast(item => item.sender.kind === "user" && item.state === "queued")
      if (!item && !withdrawing) return false
      if (item && !editor.disableSubmit && !isKeyRepeat(data)) void editQueued(item.id).catch(warn)
    } else if (turn && matchesKey(data, keys.queue)) {
      if (!editor.disableSubmit && !isKeyRepeat(data)) editor.submitWith(text => void send(text, "queue").catch(warn))
    } else if (matchesKey(data, keys.pasteImage)) {
      if (!isKeyRepeat(data)) {
        paste = new ImagePaste()
        ui.terminal.write(paste.request)
      }
    } else if (matchesKey(data, keys.exit) && !editor.getText()) exit()
    else return false
    return true
  }

  try {
    await daemon.connect()
  } catch (error) {
    const reason = clean(error instanceof Error ? error.message : String(error))
    if (reason === "Unexpected server response: 503") {
      console.error("Paseo isn't ready yet (HTTP 503). Try again in a few seconds.")
    } else {
      console.error(`Could not connect to Paseo (${reason}).`)
    }
    process.exitCode = 1
    await daemon.close()
    return
  }
  if (options.listModels || (background && (!options.resume || !prompt.trim()))) {
    try {
      if (options.listModels) {
        for (const model of await availableModels()) console.log(target(model))
      } else if (prompt.trim()) await sendBackground(prompt.trim(), options)
    } catch (error) {
      console.error(clean(String(error)))
      process.exitCode = 1
    }
    return daemon.close()
  }
  clearChat()
  showActivity()
  editor.onSubmit = text => void send(text).catch(warn)
  const stopInput = ui.addInputListener(data => {
    if (!isKeyRelease(data) && handleKey(data)) return { consume: true }
  })
  ui.start()
  const stopStatus = status.start(() => turn !== undefined)
  let stopConnection: (() => void) | undefined
  stopConnection = daemon.subscribeConnectionStatus(state => {
    if (state.status === "disconnected") exit(state.reason || "Connection lost")
  })
  try {
    if (options.continue || options.resume) {
      await resume(options.continue)
      if (!session.agent) return
    }
    if (options.model && !await chooseModel(options.model).catch(warn)) return
    if (prompt) await send(prompt)
  } finally {
    if (background) exit()
  }
}

if (import.meta.main) {
  const options = await readOptions()
  if (options) await startChat(options)
}
