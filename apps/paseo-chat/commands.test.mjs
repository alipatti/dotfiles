import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { setKittyProtocolActive, stripTerminalSequences } from "@earendil-works/pi-tui"
import { api, daemon } from "./daemon.ts"
import { activity, createPicker, editor, status, transcript, ui } from "./ui.ts"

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

test("complete commands, change models, compact, and start a fresh chat", async t => {
  let press, receive
  const release = t.mock.fn(async () => {})
  const observe = () => ({ subscribe() {}, ready: Promise.resolve(), release })
  t.mock.method(api, "observeEvents", observe)
  t.mock.method(daemon, "observeAgents", observe)
  t.mock.method(daemon, "listUsageReports", async () => ({ reports: [] }))
  t.mock.method(daemon, "connect", async () => {})
  t.mock.method(daemon, "close", async () => {})
  t.mock.method(ui.terminal, "start", input => { press = input })
  t.mock.method(ui.terminal, "stop", () => {})
  t.mock.method(ui.terminal, "write", () => {})
  t.mock.method(status, "refreshPrompt", async () => {})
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
    timeline: { subscribe(handler) {
      receive = event => handler({ event })
      return Object.assign(unsubscribe, { ready: Promise.resolve() })
    } },
    send,
  }))
  t.mock.method(api.workspaces, "create", async () => ({ agents: { create } }))
  setKittyProtocolActive(true)
  const { startChat } = await import("./chat.ts")
  await startChat()
  t.after(() => { editor.setText(""); press("\x04") })
  const render = view => stripTerminalSequences(view.render(100).join("\n"))
  const submit = async text => {
    if (text) editor.setText(text)
    press("\x1b[13;5u")
    await setImmediate()
  }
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
  for (const command of ["model", "clear", "compact", "review"]) assert.ok(render(editor).includes(command))
  assert.doesNotMatch(render(editor), /goal|help|exit/)
  assert.equal(catalog.mock.calls[0].arguments[0].draftConfig.provider, "codex")
  press("r")
  press("e")
  press("v")
  await t.waitFor(() => assert.ok(editor.isShowingAutocomplete()))
  press("\t")
  assert.equal(editor.getText(), "/review ")
  press("\x1b[200~the changes\x1b[201~")
  await submit()
  assert.equal(send.mock.calls[0].arguments[0], "/review the changes")
  assert.equal(create.mock.calls[0].arguments[0].config.provider, "codex/first")
  assert.equal(create.mock.calls[0].arguments[0].config.thinkingOptionId, "low")
  receive({ type: "turn_completed" })

  press("/")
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
  assert.deepEqual(change.mock.calls[0].arguments, ["agent", {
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
