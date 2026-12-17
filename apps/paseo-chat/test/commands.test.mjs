import assert from "node:assert/strict"
import childProcess from "node:child_process"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { stripTerminalSequences } from "@earendil-works/pi-tui"
import { mockTerminal } from "./terminal.mjs"
import { PARENT_AGENT_ID_LABEL } from "@getpaseo/protocol/agent-labels"
import { parseArgs } from "../src/cli.ts"
import { api, daemon } from "../src/daemon.ts"
import { ChatPicker } from "../src/resume.ts"
import { activity, composer, createPicker, editor, status, transcript, ui } from "../src/ui.ts"

test("stop arrows and control keys at the first and last choices", () => {
  const items = ["a", "b", "c"].map(value => ({ value, label: value }))
  const list = createPicker(items, 2)
  const check = (keys, expected) => {
    for (const key of keys) {
      list.setSelectedIndex(1)
      list.handleInput(key)
      assert.equal(list.getSelectedItem().value, expected)
      list.handleInput(key)
      assert.equal(list.getSelectedItem().value, expected)
    }
  }
  check(["\x1b[A", "\x10", "\x0b"], "a")
  check(["\x1b[B", "\x0e", "\x0a"], "c")
  check(["j", "k"], "b")
})

async function startTerminal(t, args = []) {
  const release = t.mock.fn(async () => {})
  const observe = () => ({ subscribe() {}, ready: Promise.resolve(), release })
  t.mock.method(api, "observeEvents", observe)
  t.mock.method(daemon, "observeAgents", observe)
  t.mock.method(daemon, "listUsageReports", async () => ({ reports: [] }))
  t.mock.method(daemon, "connect", async () => {})
  t.mock.method(daemon, "close", async () => {})
  const { press } = mockTerminal(t, ui.terminal)
  t.mock.method(status, "refreshPrompt", async () => {})
  const { startChat } = await import("../src/chat.ts")
  await startChat(parseArgs(args))
  t.after(() => {
    if (!editor.onSubmit) return
    editor.setText("")
    press("\x04")
  })
  const render = view => stripTerminalSequences(view.render(100).join("\n"))
  const submit = async text => {
    if (text) editor.setText(text)
    press("\x1b[13;5u")
    await setImmediate()
  }
  return { press, render, submit, release }
}

test("detach without opening a terminal once Paseo accepts the prompt", async t => {
  const accepted = Promise.withResolvers()
  const send = t.mock.fn(() => accepted.promise)
  const agent = { id: "background", send }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  const running = startTerminal(t, ["--background", "review"])
  await t.waitFor(() => assert.equal(send.mock.callCount(), 1))
  assert.equal(send.mock.calls[0].arguments[0], "review")
  assert.equal(daemon.close.mock.callCount(), 0)
  accepted.resolve()
  const { release } = await running
  assert.equal(ui.terminal.start.mock.callCount(), 0)
  assert.equal(release.mock.callCount(), 0)
  assert.equal(daemon.close.mock.callCount(), 1)
})

test("continue a running chat in the background without loading its history", async t => {
  const agent = { id: "latest", lastUserMessageAt: new Date().toISOString(), status: "running" }
  const send = t.mock.fn()
  t.mock.method(api.agents, "list", async () => ({ entries: [{ agent }], pageInfo: {} }))
  t.mock.method(api.agents, "ref", () => ({ send }))
  await startTerminal(t, ["--background", "--continue", "review"])
  assert.deepEqual(send.mock.calls[0].arguments, ["review", { activeTurnBehavior: "steer" }])
  assert.equal(ui.terminal.start.mock.callCount(), 0)
})

test("fail when Paseo disconnects before accepting a background prompt", async t => {
  const previous = process.exitCode
  t.after(() => { process.exitCode = previous })
  const report = t.mock.method(console, "error", () => {})
  const agent = { send: async () => { throw new Error("Connection lost") } }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  await startTerminal(t, ["--background", "review"])
  assert.equal(process.exitCode, 1)
  assert.match(report.mock.calls[0].arguments[0], /Connection lost/)
})

test("steer a running turn and show queued messages until Paseo delivers them", async t => {
  let receive, updateQueue
  const send = t.mock.fn(async () => {})
  const agent = {
    id: "agent", send,
    timeline: { subscribe(handler) {
      receive = event => handler({ event })
      return Object.assign(() => {}, { ready: Promise.resolve() })
    } },
    queue: { subscribe(handler) {
      updateQueue = handler
      return () => {}
    } },
  }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  const { press, render, submit } = await startTerminal(t, ["start"])
  const item = (type, text) => receive({ type: "timeline", item: { type, text } })
  assert.equal(send.mock.calls[0].arguments[0], "start")
  const spinner = activity.children[0]
  item("assistant_message", "before")
  press("a")
  press("\r")
  press("b")
  await submit()
  assert.deepEqual(send.mock.calls[1].arguments, ["a\nb", { activeTurnBehavior: "steer" }])
  item("user_message", "a\nb")
  item("assistant_message", "after")
  assert.match(render(transcript), /before\s+❯ a\s+b\s+● after/)
  assert.equal(activity.children[0], spinner)

  editor.setText("later")
  press("\x1b[13;2u")
  await setImmediate()
  assert.deepEqual(send.mock.calls[2].arguments, ["later", { activeTurnBehavior: "queue" }])
  assert.equal(editor.getText(), "")
  updateQueue({ items: [{ text: "later" }] })
  assert.match(render(composer), /Queued · later/)
  assert.doesNotMatch(render(transcript), /later/)
  await submit("/clear")
  assert.equal(editor.getText(), "/clear")
  assert.equal(send.mock.callCount(), 3)
  send.mock.mockImplementationOnce(async () => { throw new Error("Steer refused") })
  await submit("retry")
  assert.match(render(transcript), /Steer refused/)
  assert.equal(editor.getText(), "retry")
  assert.equal(activity.children[0], spinner)
  assert.equal(editor.disableSubmit, false)
  receive({ type: "turn_completed" })
  updateQueue({ items: [] })
  item("user_message", "later")
  receive({ type: "turn_started" })
  assert.doesNotMatch(render(composer), /later/)
  assert.match(render(transcript), /Worked for .*\s+❯ later/)
  assert.notEqual(activity.children[0], spinner)
  receive({ type: "turn_completed" })
})

test("up withdraws the newest queued user message for editing in an empty prompt", async t => {
  let updateQueue, receive
  const send = t.mock.fn(async () => {})
  const withdraw = t.mock.fn()
  const agent = {
    id: "agent", send,
    timeline: { subscribe(handler) {
      receive = event => handler({ event })
      return Object.assign(() => {}, { ready: Promise.resolve() })
    } },
    queue: { withdraw, subscribe(handler) {
      updateQueue = handler
      return () => {}
    } },
  }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  const { press, render, submit } = await startTerminal(t)
  await submit("start")
  const up = "\x1b[A"
  const first = { id: "1", text: "first", state: "queued", sender: { kind: "user" } }
  const image = { type: "uploaded_file", id: "file", role: "image" }
  const last = { ...first, id: "2", text: "second\nline", attachments: [image] }
  const notice = { ...first, id: "3", sender: { kind: "agent_notification" } }
  updateQueue({ items: [first, last, notice] })
  editor.setText("my\ndraft")
  press(up)
  assert.equal(editor.getCursor().line, 0)
  assert.equal(withdraw.mock.callCount(), 0)
  editor.clearDraft()

  const pending = Promise.withResolvers()
  withdraw.mock.mockImplementationOnce(() => pending.promise)
  press(up)
  updateQueue({ items: [first, notice] })
  press(up)
  assert.deepEqual(withdraw.mock.calls.map(call => call.arguments), [["2"]])
  assert.equal(editor.getText(), "")
  pending.resolve({ withdrawn: true, item: last })
  await setImmediate()
  assert.match(render(composer), /second\s+line\[Image #1\]/)
  press("!")
  await submit()
  assert.deepEqual(send.mock.calls[1].arguments, ["second\nline!", { activeTurnBehavior: "steer", attachments: [image] }])

  withdraw.mock.mockImplementationOnce(async () => ({ withdrawn: false, reason: "already_dispatching" }))
  press(up)
  await setImmediate()
  assert.equal(editor.getText(), "")
  assert.match(render(transcript), /already sending/)
  assert.equal(editor.disableSubmit, false)
  receive({ type: "turn_completed" })
  updateQueue({ items: [] })
  press(up)
  assert.equal(editor.getText(), "second\nline!")
})

test("complete commands, change models, compact, and start a fresh chat", async t => {
  let receive
  const catalog = t.mock.method(daemon, "listCommands", async ({ agentId }) => ({
    commands: [
      { name: "compact", kind: "command" },
      { name: "goal", kind: "command" },
      { name: agentId === "draft" ? "review" : "live-skill", kind: "skill" },
    ],
  }))
  const options = [{ id: "low", label: "Low" }, { id: "high", label: "High" }]
  const entries = ["codex", "antigravity"].map(provider => ({
    provider, enabled: true, status: "ready", models: [
      { id: "first", label: "First", thinkingOptions: options },
      { id: "second", label: "Second" },
    ],
  }))
  const models = t.mock.method(api.providers, "waitForReady", async () => ({ entries }))
  const apply = t.mock.method(daemon, "applyAgentConfig", async () => null)
  const change = t.mock.method(daemon, "switchAgentProvider", async () => ({}))
  const send = t.mock.fn(async () => {})
  const unsubscribe = t.mock.fn()
  const create = t.mock.fn(async () => ({
    id: "agent",
    queue: { subscribe: () => () => {} },
    timeline: { subscribe(handler) {
      receive = event => handler({ event })
      return Object.assign(unsubscribe, { ready: Promise.resolve() })
    } },
    send,
  }))
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create } }))
  const { press, render, submit, release } = await startTerminal(t, ["--model", "codex/first"])
  assert.match(render(status), /first/)
  const choose = async (index = 0) => {
    for (let i = 0; i < index; i++) press("\x1b[B")
    press("\r")
    await setImmediate()
  }

  const loading = Promise.withResolvers()
  models.mock.mockImplementationOnce(() => loading.promise)
  await submit("/model")
  assert.match(render(activity), /Loading models/)
  press("\x03")
  await setImmediate()
  assert.equal(editor.disableSubmit, false)
  loading.resolve({ entries })

  await submit("/model")
  await choose()
  await choose()
  press("\x1b[B")
  press("\x10")
  await choose()
  assert.match(render(status), /first low/)
  assert.equal(create.mock.callCount(), 0)
  assert.equal(apply.mock.callCount(), 0)

  press("/")
  await t.waitFor(() => assert.ok(editor.isShowingAutocomplete()))
  for (const command of ["model", "clear", "archive", "resume", "desktop"]) assert.ok(render(editor).includes(command))
  for (let i = 0; i < 5; i++) press("\x1b[B")
  assert.match(render(editor), /compact/)
  assert.doesNotMatch(render(editor), /goal|help|exit/)
  assert.equal(catalog.mock.calls[0].arguments[0].draftConfig.provider, "codex")
  const height = ui.render(100).length
  for (const key of "rev") {
    press(key)
    assert.equal(ui.render(100).length, height)
    await setImmediate()
    assert.equal(ui.render(100).length, height)
  }
  assert.doesNotMatch(render(editor), /resume/)
  assert.match(render(editor), /review/)
  press("\t")
  assert.equal(editor.getText(), "/review ")
  press("\x1b[200~the changes\x1b[201~")
  await submit()
  assert.equal(send.mock.calls[0].arguments[0], "/review the changes")
  assert.equal(create.mock.calls[0].arguments[0].config.provider, "codex/first")
  assert.equal(create.mock.calls[0].arguments[0].config.thinkingOptionId, "low")
  receive({ type: "turn_completed" })

  for (const key of "/liv") press(key)
  await t.waitFor(() => assert.match(render(editor), /live-skill/))
  assert.equal(catalog.mock.calls.at(-1).arguments[0].agentId, "agent")
  press("\x03")
  await submit("/compact")
  assert.equal(send.mock.calls.at(-1).arguments[0], "/compact")
  assert.equal(editor.disableSubmit, false)
  receive({ type: "timeline", item: { type: "compaction", status: "completed" } })
  assert.match(render(transcript), /Context compacted/)

  await submit("/model")
  assert.match(render(activity), /Provider/)
  press("\x03")
  await setImmediate()
  assert.equal(editor.disableSubmit, false)
  assert.equal(apply.mock.callCount(), 0)
  await submit("/model")
  press("\x1b[D")
  assert.match(render(activity), /Provider/)
  press("\x1b[C")
  assert.match(render(activity), /First/)
  press("\x1b[C")
  assert.match(render(activity), /Reasoning effort/)
  press("\x1b[106;5u")
  press("\x1b[C")
  await setImmediate()
  assert.match(render(activity), /Reasoning effort/)
  assert.equal(apply.mock.callCount(), 0)
  press("\x1b[D")
  press("\x1b[D")
  assert.match(render(activity), /Provider/)
  await submit()
  assert.deepEqual(apply.mock.calls[0].arguments, [
    "agent", { modelId: "first", thinkingOptionId: "high" }, { expectedProvider: "codex" },
  ])
  assert.match(render(status), /first high/)

  await submit("/model")
  await choose(1)
  press("\x1b[B")
  press("\x1b[C")
  assert.match(render(activity), /Model · antigravity/)
  await choose()
  assert.equal(change.mock.callCount(), 0)
  await submit("continue")
  const [id, { messageId, ...optionsSent }] = change.mock.calls[0].arguments
  assert.ok(messageId)
  assert.deepEqual([id, optionsSent], ["agent", {
    provider: "antigravity", model: "second", modeId: "accept-edits", text: "continue", attachments: [],
  }])
  receive({ type: "turn_completed", usage: { contextWindowUsedTokens: 25, contextWindowMaxTokens: 100 } })
  assert.match(render(status), /25%/)
  catalog.mock.mockImplementationOnce(async () => ({ commands: [] }))
  await submit("/compact")
  assert.match(render(transcript), /doesn't support/)
  assert.equal(editor.disableSubmit, false)
  await submit("/clear")
  assert.equal(render(transcript), "")
  assert.doesNotMatch(render(status), /25%/)
  assert.equal(unsubscribe.mock.callCount(), 1)
  assert.equal(release.mock.callCount(), 3)
  assert.equal(create.mock.callCount(), 1)
  await submit("/compact")
  assert.match(render(transcript), /Nothing to compact/)
  assert.equal(send.mock.callCount(), 2)
  await submit("fresh")
  assert.equal(create.mock.callCount(), 2)
  assert.equal(create.mock.calls[1].arguments[0].config.provider, "antigravity/second")
  assert.equal(send.mock.calls.at(-1).arguments[0], "fresh")
  receive({ type: "turn_completed" })
})

for (const ssh of [false, true]) {
  test(`detach only after the desktop opener succeeds ${ssh ? "over SSH" : "locally"}`, async t => {
    const env = process.env
    t.after(() => { process.env = env })
    process.env = { ...env, SSH_CONNECTION: ssh ? "connected" : "", SSH_CLIENT: "", SSH_TTY: "", KITTY_LISTEN_ON: "" }
    const open = t.mock.method(childProcess, "execFileSync", () => {})
    const remote = t.mock.method(childProcess, "spawnSync", () => ({ status: 0 }))
    t.mock.method(daemon, "getLastServerInfoMessage", () => ({ serverId: "host" }))
    const agent = {
      id: "chat", send: t.mock.fn(),
      queue: { subscribe: () => () => {} },
      timeline: { subscribe: () => Object.assign(() => {}, { ready: Promise.resolve() }) },
    }
    t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
    const { submit, render } = await startTerminal(t)
    await submit("/desktop")
    assert.equal(open.mock.callCount(), 0)
    await submit("work")
    if (ssh) {
      await submit("/desktop")
      assert.equal(remote.mock.callCount(), 0)
      process.env.KITTY_LISTEN_ON = "unix:/forwarded"
      remote.mock.mockImplementationOnce(() => ({ status: 1 }))
    } else open.mock.mockImplementationOnce(() => { throw new Error("No handler") })
    await submit("/desktop")
    if (!ssh) assert.match(render(transcript), /No handler/)
    assert.equal(daemon.close.mock.callCount(), 0)
    await submit("/desktop")
    if (ssh) {
      assert.equal(open.mock.callCount(), 0)
      const [cmd, args] = remote.mock.calls[1].arguments
      assert.deepEqual([cmd, ...args.slice(0, 2)], ["kitten", "@", "run"])
      assert.equal(args.at(-1), "paseo://h/host/agent/chat")
    } else assert.deepEqual(open.mock.calls[1].arguments[1], ["paseo://h/host/agent/chat"])
    assert.equal(agent.send.mock.callCount(), 1)
    assert.equal(daemon.close.mock.callCount(), 1)
  })
}

test("archive the workspace only for its last unarchived agent", async t => {
  let receive
  const agent = {
    id: "chat", workspaceId: "workspace", archive: t.mock.fn(), send: t.mock.fn(),
    queue: { subscribe: () => () => {} },
    timeline: { subscribe(handler) {
      receive = event => handler({ event })
      return Object.assign(() => {}, { ready: Promise.resolve() })
    } },
  }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  const archive = t.mock.method(api.workspaces, "archive", async () => ({ error: null }))
  const entries = [{ agent }]
  const list = t.mock.method(api.agents, "list", async () => ({ entries }))
  const { submit, render } = await startTerminal(t, ["start"])
  await submit("/archive")
  assert.equal(list.mock.callCount(), 0)
  receive({ type: "turn_completed" })

  archive.mock.mockImplementationOnce(async () => ({ error: "Archive failed" }))
  await submit("/archive")
  assert.match(render(transcript), /Archive failed/)
  assert.equal(editor.disableSubmit, false)
  await submit("/archive")
  assert.deepEqual(list.mock.calls[0].arguments[0].filter, { workspaceId: "workspace", includeArchived: false })
  assert.deepEqual(archive.mock.calls[1].arguments, ["workspace"])
  assert.equal(agent.archive.mock.callCount(), 0)
  assert.equal(render(transcript), "")

  entries.push({ agent: { id: "other" } })
  await submit("next")
  receive({ type: "turn_completed" })
  await submit("/archive")
  assert.equal(agent.archive.mock.callCount(), 1)
  assert.equal(archive.mock.callCount(), 2)
  assert.equal(render(transcript), "")
})

test("continue and resume use Paseo history and send to the selected agent", async t => {
  const create = t.mock.method(api.workspaces, "create", assert.fail)
  const change = t.mock.method(daemon, "switchAgentProvider", assert.fail)
  const date = new Date().toISOString()
  const latest = {
    id: "latest", title: "Recent chat", updatedAt: date, lastUserMessageAt: date,
    provider: "claude", model: "my-model", thinkingOptionId: "high", pendingPermissions: [],
    lastUsage: { contextWindowUsedTokens: 40, contextWindowMaxTokens: 100 },
  }
  const older = { ...latest, id: "older", title: "Older chat", provider: "codex", model: "older-model" }
  const child = { ...latest, id: "child", labels: { [PARENT_AGENT_ID_LABEL]: latest.id } }
  t.mock.method(daemon, "listProviderSubagents", async parent => ({
    subagents: parent === latest.id ? [{ id: "running", title: "Existing child", status: "running" }] : [],
  }))
  const list = t.mock.method(api.agents, "list", async ({ page }) => page.cursor
    ? { entries: [{ agent: latest }, { agent: older, project: { workspaceName: "Sidebar title" } }], pageInfo: { nextCursor: null } }
    : { entries: [{ agent: child }], pageInfo: { nextCursor: "more" } })
  const send = t.mock.fn(async () => {})
  const unsubscribed = []
  let receive
  const refetch = t.mock.fn(async agent => {
    const question = { type: "user_message", text: agent.id + " question" }
    const reply = { type: "assistant_message", text: "reply" }
    receive({ type: "timeline", item: reply }, 2)
    receive({ type: "timeline", item: { ...reply, text: " continued" } }, 3)
    return { agent: { ...agent, status: "running" }, entries: [{ item: question }, { item: reply }], endCursor: { seq: 2 } }
  })
  t.mock.method(api.agents, "ref", agent => ({
    id: agent.id,
    queue: { subscribe(handler) {
      handler({ items: [{ text: agent.id + " pending" }] })
      return () => {}
    } },
    send: text => send(agent.id, text),
    timeline: {
      subscribe(handler) {
        receive = (event, seq, epoch) => handler({ agentId: agent.id, event, seq, epoch })
        return Object.assign(() => unsubscribed.push(agent.id), { ready: Promise.resolve() })
      },
      refetch: () => refetch(agent),
    },
  }))
  const { press, render, submit } = await startTerminal(t, ["--continue"])
  const [options] = list.mock.calls[0].arguments
  assert.deepEqual(options.filter, { cwd: process.cwd(), includeArchived: false })
  assert.deepEqual(options.sort, [{ key: "updated_at", direction: "desc" }])
  assert.match(render(status), /my-model high 40%/)
  assert.match(render(transcript), /latest question/)
  assert.match(render(activity), /1 subagent running/)
  assert.match(render(composer), /Queued · latest pending/)
  assert.match(render(transcript), /reply continued/)
  assert.equal(render(transcript).match(/reply/g).length, 1)
  assert.equal(send.mock.callCount(), 0)
  assert.equal(editor.disableSubmit, false)
  receive({ type: "turn_completed" })
  await submit("/resume")
  assert.match(render(activity), /→ .*Sidebar title/)
  assert.doesNotMatch(render(ui), /my-model high/)
  assert.doesNotMatch(render(activity), /Recent chat/)
  press("\x03")
  await setImmediate()
  assert.match(render(ui), /my-model high/)
  assert.deepEqual(unsubscribed, [])

  const latestEvent = receive
  refetch.mock.mockImplementationOnce(async () => { throw new Error("history unavailable") })
  await submit("/resume")
  press("\r")
  await setImmediate()
  assert.deepEqual(unsubscribed, ["older"])
  assert.match(render(transcript), /history unavailable/)
  assert.match(render(ui), /my-model high/)
  await submit("follow up")
  assert.deepEqual(send.mock.calls[0].arguments, ["latest", "follow up"])
  latestEvent({ type: "turn_completed" })

  await submit("/resume")
  press("\r")
  await setImmediate()
  assert.deepEqual(unsubscribed, ["older", "latest"])
  assert.match(render(transcript), /older question/)
  assert.match(render(composer), /Queued · older pending/)
  assert.doesNotMatch(render(composer), /latest pending/)
  assert.doesNotMatch(render(transcript), /latest question/)
  assert.match(render(ui), /older-model/)
  receive({ type: "turn_completed" })
  await submit("another prompt")
  assert.deepEqual(send.mock.calls[1].arguments, ["older", "another prompt"])
  assert.equal(change.mock.callCount(), 0)
  assert.equal(create.mock.callCount(), 0)
  receive({ type: "turn_completed" })

  editor.setText("unsent draft")
  for (const type of ["rewind", "replacement"]) {
    const page = Promise.withResolvers()
    refetch.mock.mockImplementationOnce(() => page.promise)
    receive({ type, epoch: type })
    assert.equal(editor.disableSubmit, true)
    const item = { type: "assistant_message", text: type }
    receive({ type: "timeline", item }, 3, type)
    receive({ type: "timeline", item: { ...item, text: " continued" } }, 4, type)
    page.resolve({ agent: { ...older, status: "running" }, entries: [{ item }], endCursor: { epoch: type, seq: 3 } })
    await setImmediate()
    assert.doesNotMatch(render(transcript), /older question/)
    assert.match(render(transcript), new RegExp("● " + type + " continued"))
    assert.equal(editor.getText(), "unsent draft")
    receive({ type: "turn_completed" })
    assert.equal(editor.disableSubmit, false)
  }
})

test("show prompts from another client in order and ignore delayed echoes by id", async t => {
  let receive
  const send = t.mock.fn(async () => {})
  const agent = {
    id: "shared", send, queue: { subscribe: () => () => {} },
    timeline: {
      subscribe(handler) {
        receive = event => handler({ agentId: "shared", event })
        return Object.assign(() => {}, { ready: Promise.resolve() })
      },
    },
  }
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create: async () => agent } }))
  const { submit, render } = await startTerminal(t)
  const push = item => receive({ type: "timeline", item })
  await submit("same prompt")
  const { messageId } = send.mock.calls[0].arguments[1]
  receive({ type: "turn_completed" })
  await submit("second prompt")
  push({ type: "user_message", text: "same prompt", clientMessageId: messageId })
  push({ type: "assistant_message", text: "before" })
  const remote = { type: "user_message", text: "same prompt", clientMessageId: "gui" }
  push(remote)
  push(remote)
  push({ type: "assistant_message", text: "after" })
  push({ type: "user_message", text: "", messageId: "image" })
  receive({ type: "turn_completed" })
  const output = render(transcript)
  assert.equal(output.match(/same prompt/g).length, 2)
  assert.match(output, /second prompt.*before.*same prompt.*after.*\[Image\]/s)
})

test("keep the initial prompt unsent when a model is unavailable", async t => {
  const create = t.mock.method(api.workspaces, "create", assert.fail)
  t.mock.method(api.providers, "waitForReady", async () => ({ entries: [] }))
  const { render } = await startTerminal(t, ["--model", "missing/model", "prompt"])
  assert.match(render(transcript), /No models available/)
  assert.match(render(status), /claude-fable-5-2/)
  assert.equal(create.mock.callCount(), 0)
})

test("cancel the startup resume picker without sending the prompt", async t => {
  const pick = t.mock.method(ChatPicker.prototype, "pick", async () => undefined)
  const create = t.mock.method(api.workspaces, "create", assert.fail)
  await startTerminal(t, ["--resume", "prompt"])
  assert.equal(pick.mock.calls[0].arguments[0], false)
  assert.equal(create.mock.callCount(), 0)
})

test("continue leaves the composer ready when the folder has no chats", async t => {
  const create = t.mock.method(api.workspaces, "create", assert.fail)
  t.mock.method(api.agents, "list", async () => ({ entries: [], pageInfo: { nextCursor: null } }))
  const { render } = await startTerminal(t, ["--continue", "follow up"])
  assert.match(render(transcript), /No chats in this folder/)
  assert.equal(create.mock.callCount(), 0)
  assert.equal(editor.disableSubmit, false)
})

test("resume hides the footer and keeps two lines per chat while scrolling", async t => {
  t.mock.getter(ui.terminal, "rows", () => 14)
  const date = new Date(2026, 11, 15, 9, 5).toISOString()
  const entries = Array.from({ length: 10 }, (_, i) => ({
    project: { workspaceName: "Chat " + i + " lengthy title".repeat(i) },
    agent: {
      id: String(i), title: "Prompt " + i, provider: "codex",
      model: "model-" + i, updatedAt: date, lastUserMessageAt: date,
    },
  }))
  t.mock.method(api.agents, "list", async () => ({ entries, pageInfo: { nextCursor: null } }))
  const { press, submit, render } = await startTerminal(t)
  await submit("/resume")
  assert.equal(render(composer), "")
  const box = editor.render(40)
  box[1] = box[1].replace("❯", "/")
  assert.deepEqual(activity.render(40).slice(0, 3), box)
  assert.match(render(activity), /Chat 0\s*\n    model-0 · Prompt 0\s*\n  2026-12-15 09:05  Chat 1/)
  const height = ui.render(40).length
  assert.equal(height, 14)
  for (let i = 0; i < entries.length; i++) {
    if (i) press("\x1b[B")
    assert.equal(ui.render(40).length, height)
    const lines = render(activity).split("\n")
    const selected = lines.findIndex(line => line.startsWith("→ 2026-12-15 09:05  Chat " + i))
    assert.ok(selected >= 0)
    assert.equal(lines[selected + 1].trimEnd(), `    model-${i} · Prompt ${i}`)
  }
  for (const key of "cHaT 4") press(key)
  assert.equal(render(ui), render(activity))
  assert.match(render(activity), /model-4/)
  assert.doesNotMatch(render(activity), /Chat 3/)
  assert.equal(ui.render(40).length, height)
  press("x")
  press("\r")
  assert.match(render(activity), /No matching chats/)
  assert.doesNotMatch(render(activity), /model-/)
  assert.equal(ui.render(40).length, height)
  press("\x7f")
  assert.match(render(activity), /model-4/)
  press("\x15")
  assert.match(render(activity), /model-0/)
  press("\x1b[6~")
  assert.match(render(activity), /→ .*Chat 5/)
  assert.equal(editor.getText(), "")
  press("\x1b")
  await setImmediate()
  assert.equal(render(activity), "")
  assert.ok(composer.children.includes(editor))
})

test("search unarchived chats across pages by workspace and individual title", async t => {
  const date = new Date().toISOString()
  const project = { workspaceName: "TUI wrapper" }
  const agent = { id: "recent", title: "Add commands", provider: "codex", updatedAt: date, lastUserMessageAt: date }
  const older = { ...agent, id: "old", title: "Fix autocomplete" }
  t.mock.method(api.agents, "list", async ({ page, filter }) => {
    assert.equal(filter.includeArchived, false)
    return page.cursor
      ? { entries: [{ project, agent: older }], pageInfo: {} }
      : { entries: [{ project, agent }], pageInfo: { nextCursor: "older" } }
  })
  t.mock.method(ui, "requestRender", () => {})
  const picker = new ChatPicker()
  const choice = picker.pick(false)
  const render = () => stripTerminalSequences(picker.render(100).join("\n"))
  await setImmediate()
  assert.equal(render().match(/TUI wrapper/g)?.length, 2)
  picker.handleKey("\x1b[200~wrapper AutoComplete\x1b[201~")
  assert.match(render(), /Fix autocomplete/)
  assert.doesNotMatch(render(), /Add commands/)
  picker.handleKey("\r")
  assert.equal(await choice, older)
})
