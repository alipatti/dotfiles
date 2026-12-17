import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { CURSOR_MARKER, ProcessTerminal, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui"
import { mockTerminal } from "./terminal.mjs"
import { api, daemon } from "../src/daemon.ts"
import { Permission } from "../src/permissions.ts"
import { ChatScreen } from "../src/screen.ts"
import { formatPrompt, Status } from "../src/status.ts"
import { providerChild } from "../src/subagents.ts"
import { Transcript } from "../src/transcript.ts"
import { agentLabel } from "../src/tools.ts"
import { activity, composer, editor, status, transcript, ui } from "../src/ui.ts"

test("explain connection failures before starting the terminal", async t => {
  const { startChat } = await import("../src/chat.ts")
  const previous = process.exitCode
  t.after(() => { process.exitCode = previous })
  const connect = t.mock.method(daemon, "connect", async () => { throw new Error("Unexpected server response: 503") })
  const close = t.mock.method(daemon, "close", async () => {})
  const report = t.mock.method(console, "error", () => {})
  t.mock.method(ui, "start", assert.fail)
  await startChat()
  assert.equal(process.exitCode, 1)
  assert.match(report.mock.calls[0].arguments[0], /Paseo isn't ready yet .*503.*Try again/)

  connect.mock.mockImplementation(async () => { throw new Error("connect ECONNREFUSED 127.0.0.1:6767") })
  await startChat()
  assert.match(report.mock.calls[1].arguments[0], /Could not connect to Paseo .*ECONNREFUSED/)
  await startChat({ background: true, prompt: "review" })
  assert.deepEqual(report.mock.calls[2].arguments, report.mock.calls[1].arguments)
  assert.equal(connect.mock.callCount(), 3)
  assert.equal(close.mock.callCount(), 3)
})

test("replace starship fill with a bar only when both sides have content", () => {
  const left = "\n\x1b[1;36mmy project\x1b[0m \x1b[1;30m \x1b[0m"
  const right = "\x1b[97mmain \x1b[32m+3\x1b[0m \x1b[31m-1\x1b[0m"
  const line = formatPrompt(left + right + "\n❯")
  assert.equal(line, "my project | main +3 -1")
  assert.equal(formatPrompt(left + "\n❯"), "my project")
})

test("refresh the shell prompt during active turns and stop on exit", t => {
  t.mock.timers.enable({ apis: ["setInterval"] })
  t.mock.method(api, "observeEvents", () => ({ subscribe() {}, release() {} }))
  t.mock.method(daemon, "listUsageReports", async () => ({ reports: [] }))
  const footer = new Status({ requestRender() {} })
  const refresh = t.mock.method(footer, "refreshPrompt", async () => {})
  let active = false
  const stop = footer.start(() => active)
  t.mock.timers.tick(3_000)
  assert.equal(refresh.mock.callCount(), 1)
  active = true
  t.mock.timers.tick(6_000)
  assert.equal(refresh.mock.callCount(), 3)
  active = false
  t.mock.timers.tick(3_000)
  assert.equal(refresh.mock.callCount(), 3)
  active = true
  stop()
  t.mock.timers.tick(3_000)
  assert.equal(refresh.mock.callCount(), 3)
})

test("pull scrollback into the gap after a panel shrinks in kitty", t => {
  const terminal = new ProcessTerminal()
  Object.defineProperties(terminal, { rows: { value: 8 }, columns: { value: 40 } })
  const { write: writes } = mockTerminal(t, terminal)
  const screen = new ChatScreen(terminal, true)
  const lines = Array.from({ length: 12 }, (_, i) => String(i))
  screen.addChild({ render: () => [...lines, CURSOR_MARKER + "prompt", "footer"] })
  screen.start()
  t.after(() => screen.stop())
  screen.renderNow()
  lines.splice(-3)
  screen.renderNow()
  assert.equal(writes.mock.calls.at(-1).arguments[0], "\x1b[3+T\x1b[3B")
  assert.equal(screen.captureRenderState().previousViewportTop, 3)
  lines.push("more")
  screen.renderNow()
  const state = screen.captureRenderState()
  assert.equal(state.hardwareCursorRow - state.previousViewportTop, 6)
  assert.ok(!writes.mock.calls.some(call => call.arguments[0].includes("\x1b[3J")))
})

test("keep the same text in kitty when groups above and below it expand", t => {
  const terminal = new ProcessTerminal()
  Object.defineProperties(terminal, { rows: { value: 10 }, columns: { value: 60 } })
  const { write: writes } = mockTerminal(t, terminal)
  const screen = new ChatScreen(terminal, true)
  const chat = new Transcript(() => screen.requestRender())
  screen.addChild(chat)
  screen.start()
  t.after(() => screen.stop())
  const tool = callId => chat.tool({
    type: "tool_call", callId, name: "shell", status: "completed",
    detail: { type: "shell", command: "echo " + callId, output: "line 1\nline 2" },
  })
  tool("above")
  chat.message("before\nreading here\nafter")
  tool("below")
  chat.message("more\n".repeat(20))
  screen.renderNow()
  const initial = screen.captureRenderState()
  const row = initial.previousLines.findIndex(line => line.includes("reading here"))
  assert.ok(row > 0)
  let offset = initial.previousViewportTop - row
  for (const detail of ["calls", "output", "output"]) {
    screen.keepPosition(chat, offset, () => chat.toggle(detail))
    const marker = writes.mock.calls.at(-1).arguments[0]
    const encoded = /^\x1b\]1337;SetUserVar=paseo_chat=(.+)\x07$/.exec(marker)[1]
    offset = Number(Buffer.from(encoded, "base64").toString())
    const state = screen.captureRenderState()
    assert.match(state.previousLines[state.previousViewportTop - offset], /reading here/)
  }
  assert.equal(offset, initial.previousViewportTop - row)
  screen.keepPosition(chat, 0, () => chat.toggle("output"))
  assert.match(screen.captureRenderState().previousLines.join(""), /echo above/)
  assert.ok(!writes.mock.calls.some(call => call.arguments[0].includes("\x1b[3J")))
})

function pasteText(text) {
  editor.handleInput("\x1b[200~" + text + "\x1b[201~")
}

test("paste twice to expand only the latest placeholder in place", t => {
  t.after(() => editor.clearDraft())
  editor.setText("()")
  editor.handleInput("\x1b[D")
  const first = "a".repeat(1001)
  const second = "line\r\n".repeat(10) + "end"
  pasteText(first)
  pasteText(second)
  const collapsed = editor.getText()
  assert.equal(collapsed, "([paste #1 1001 chars][paste #2 +11 lines])")
  pasteText(second)
  const expanded = "([paste #1 1001 chars]" + "line\n".repeat(10) + "end)"
  assert.equal(editor.getText(), expanded)
  assert.deepEqual(editor.getCursor(), { line: 10, col: 3 })
  editor.handleInput("\x1f") // undo
  assert.equal(editor.getText(), collapsed)
  assert.equal(editor.getExpandedText(), "(" + first + "line\n".repeat(10) + "end)")
})

test("repeat short pastes and start a new paste after moving the cursor", t => {
  t.after(() => editor.clearDraft())
  pasteText("x")
  pasteText("x")
  const long = "a".repeat(1001)
  pasteText(long)
  editor.handleInput("\x1b[D")
  pasteText(long)
  assert.equal(editor.getText(), "xx[paste #2 1001 chars][paste #1 1001 chars]")
  pasteText(long)
  assert.equal(editor.getText(), "xx" + long + "[paste #1 1001 chars]")
})

test("send multiline prompts to one agent and interrupt a follow-up", async t => {
  let receive, providerUpdate, managedUpdate, usageUpdate, agentUpdate, messageId
  t.mock.method(api, "observeEvents", ([event]) => ({
    subscribe({ update }) {
      if (event === "status.usage_report_changed") usageUpdate = update
      else providerUpdate = update
    },
    release: async () => {},
    ready: Promise.resolve(),
  }))
  t.mock.method(daemon, "observeAgents", ({ filter }) => ({
    subscribe({ update }) {
      if (filter.query) agentUpdate = update
      else managedUpdate = update
    },
    release: async () => {},
    ready: Promise.resolve(),
  }))
  const report = {
    id: "test-account", account: {}, sourceId: "claude", sourceLabel: "Claude",
    fetchedAt: "2026-12-15T18:46:40Z",
    report: { status: "available", windows: [
      { id: "session", label: "Session", shortLabel: "5h", usedPct: 17, summary: true },
      { id: "other", label: "Other", usedPct: 25 },
    ] },
  }
  t.mock.method(daemon, "listUsageReports", async (_, publish) => {
    publish(report)
    return { reports: [report] }
  })
  const sent = []
  const create = t.mock.fn(async () => ({
    id: "test",
    queue: { subscribe: () => () => {} },
    timeline: {
      subscribe(handler) {
        receive = handler
        return Object.assign(() => {}, { ready: Promise.resolve() })
      },
    },
    send: async (text, { messageId: id, ...options }) => {
      messageId = id
      sent.push(Object.keys(options).length ? { text, ...options } : text)
    },
  }))
  const createWorkspace = t.mock.method(api.workspaces, "create", async () => ({ agents: { create } }))
  t.mock.method(daemon, "connect", async () => {})
  const cancel = t.mock.method(daemon, "cancelAgent", async () => {})
  const close = t.mock.method(daemon, "close", async () => {})
  const { press, write } = mockTerminal(t, ui.terminal)
  const { startChat } = await import("../src/chat.ts")
  await startChat()
  t.after(() => {
    if (!close.mock.callCount()) {
      editor.setText("")
      press("\x04")
    }
  })

  press("a")
  press("\r")
  press("b")
  assert.equal(createWorkspace.mock.callCount(), 0)
  assert.equal(create.mock.callCount(), 0)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent, ["a\nb"])
  assert.ok(messageId)
  receive({ event: { type: "timeline", item: { type: "user_message", text: "a\nb", clientMessageId: messageId } } })
  assert.deepEqual(createWorkspace.mock.calls[0].arguments[0], {
    source: { kind: "directory", path: process.cwd() },
    firstAgentContext: { prompt: "a\nb" },
  })
  assert.equal(create.mock.calls[0].arguments[0].prompt, undefined)
  const footer = () => stripTerminalSequences(status.render(120).join("\n"))
  assert.match(footer(), / 17%/)
  assert.doesNotMatch(footer(), /Other/)
  const lastUsage = { contextWindowUsedTokens: 168000, contextWindowMaxTokens: 258400 }
  agentUpdate({ type: "agent_update", payload: { kind: "upsert", agent: { id: "test", model: "Gemini", lastUsage } } })
  assert.match(footer(), /Gemini 65% \(258k\) *\n * 17%/)
  const updated = structuredClone(report)
  updated.report.windows[0].usedPct = 22
  usageUpdate({ type: "status", payload: { status: "usage_report_changed", report: updated } })
  assert.match(footer(), / 22%/)
  const weekly = {
    ...report, id: "weekly", sourceId: "codex", sourceLabel: "Codex",
    report: { status: "available", windows: [{ id: "week", label: "Weekly", shortLabel: "wk", usedPct: 95 }] },
  }
  usageUpdate({ type: "status", payload: { status: "usage_report_changed", report: weekly } })
  for (const width of [120, 34]) {
    const rendered = status.render(width)
    for (const line of rendered) assert.match(line, /^ *\x1b\[90m[^\x1b]+\x1b\[39m *$/)
    assert.match(rendered.join("\n"), / 22% \|  95%/)
  }
  const lines = transcript.render(80)
  assert.equal(lines[0], editor.render(80)[0])
  assert.deepEqual(lines.map(line => stripTerminalSequences(line).trimEnd()), ["─".repeat(80), "❯ a", "  b"])
  for (const line of lines.slice(1)) {
    assert.match(line, /\x1b\[100m/)
    assert.equal(visibleWidth(line), 80)
  }
  assert.equal(ui.getShowHardwareCursor(), true)
  assert.ok(write.mock.calls.some(call => call.arguments[0] === "\x1b[6 q"))

  for (const text of ["**he", "\x1b[", "2Jllo**"]) {
    receive({ event: { type: "timeline", item: { type: "assistant_message", text } } })
  }
  function tool(callId, command, status, output) {
    const detail = { type: "shell", command, output, exitCode: output ? 0 : null }
    const item = { type: "tool_call", name: "shell", callId, status, detail }
    receive({ event: { type: "timeline", item } })
  }
  tool("1", "pwd", "running")
  tool("1", "pwd", "completed", "/tmp")
  tool("2", "wc -l test", "completed", "3 test")
  const item = { type: "assistant_message", text: "\n\n---\n\nUse `wc`." }
  receive({ event: { type: "timeline", item } })
  receive({ event: { type: "turn_completed" } })

  ui.renderNow()
  const output = () => stripTerminalSequences(transcript.render(80).join("\n"))
  assert.match(output(), /● hello/)
  assert.doesNotMatch(transcript.render(80).join("\n"), /\x1b\[2J/)
  assert.match(output(), /› 2 commands/)
  assert.doesNotMatch(output(), /pwd/)
  assert.match(output(), /● Use wc\./)
  assert.match(output(), /✻ Worked for \d+s · done /)
  assert.match(transcript.render(80).join("\n"), /\x1b\[34mwc/)

  press("\x0f")
  assert.match(output(), /pwd · completed/)
  assert.doesNotMatch(output(), /3 test/)
  press("\x1b]paseo;output;0\x07")
  assert.match(output(), /exit: 0\s+\/tmp/)
  assert.match(output(), /3 test/)
  press("\x1b[111;6u")
  assert.doesNotMatch(output(), /pwd/)

  press("c")
  press("\x1b[13;5u")
  assert.deepEqual(sent, ["a\nb", "c"])
  assert.equal(output().split("\n").filter(line => line === "─".repeat(80)).length, 1)
  assert.equal(create.mock.callCount(), 1)
  assert.equal(createWorkspace.mock.callCount(), 1)

  const panel = () => stripTerminalSequences(activity.render(80).join("\n"))
  const decisions = t.mock.method(daemon, "respondToPermissionAndWait", async () => {})
  function request(id, overrides = {}) {
    const request = {
      id, provider: "codex", name: "paseo.list_providers", kind: "tool",
      title: "MCP approval: paseo", mcp: { server: "paseo", tool: "list_providers" },
      description: 'Allow the paseo MCP server to run tool "list_providers"?',
      input: { mode: "form", requestedSchema: { type: "object" }, url: null },
      ...overrides,
    }
    receive({ agentId: "test", event: { type: "permission_requested", request } })
  }
  request("mcp")
  request("command", { mcp: undefined, title: "Run command", description: "Inspect files", input: { command: "pwd" } })
  assert.match(panel(), /paseo\.list_providers\s+Allow the paseo MCP server/)
  assert.match(panel(), /Allow \[ctrl\+y\]\s+Deny \[ctrl\+x\]/)
  assert.doesNotMatch(panel(), /requestedSchema|pwd/)
  press("y")
  press("\x0e")
  assert.equal(editor.getText(), "y")
  assert.equal(decisions.mock.callCount(), 0)
  press("\x19")
  press("\x18")
  assert.match(panel(), /Sending decision/)
  assert.equal(decisions.mock.callCount(), 1)
  assert.deepEqual(decisions.mock.calls[0].arguments, ["test", "mcp", { behavior: "allow", selectedActionId: "accept" }])
  await setImmediate()
  receive({ agentId: "test", event: { type: "permission_resolved", requestId: "mcp" } })
  assert.match(panel(), /Run command\s+Inspect files\s+\{\s+"command": "pwd"/)
  decisions.mock.mockImplementationOnce(async () => { throw new Error("Timed out") })
  press("\x18")
  await setImmediate()
  assert.match(panel(), /Timed out/)
  press("\x18")
  await setImmediate()
  assert.equal(decisions.mock.callCount(), 3)
  assert.deepEqual(decisions.mock.calls[2].arguments, [
    "test", "command", { behavior: "deny", selectedActionId: "reject", message: "Denied by user" },
  ])
  assert.match(panel(), /Thinking/)
  assert.equal(editor.getText(), "y")
  editor.setText("")
  request("external")
  receive({ agentId: "test", event: { type: "permission_resolved", requestId: "external" } })
  assert.match(panel(), /Thinking/)
  assert.equal(decisions.mock.callCount(), 3)

  request("plan", {
    kind: "plan", title: "Plan", mcp: undefined, description: "Review before implementation",
    input: { plan: "Update the tests" },
    actions: [{ id: "implement", behavior: "allow", label: "Implement" }],
  })
  receive({ agentId: "test", event: { type: "turn_completed" } })
  assert.match(panel(), /Update the tests\s+Implement \[ctrl\+y\]/)
  press("\x19")
  await setImmediate()
  assert.deepEqual(decisions.mock.calls[3].arguments, [
    "test", "plan", { behavior: "allow", selectedActionId: "implement" },
  ])
  assert.equal(panel(), "")
  receive({ agentId: "test", event: { type: "turn_started" } })
  assert.match(panel(), /Thinking/)

  press("z")
  const input = { questions: [
    { header: "Color", question: "Pick one", options: [{ label: "Red" }, { label: "Blue" }], isOther: true },
    { header: "Files", question: "Pick several", options: [{ label: "One" }, { label: "Two" }], multiSelect: true, allowOther: true },
    { header: "Notes", question: "Describe it", options: [], placeholder: "Type notes" },
  ] }
  request("questions", { kind: "question", name: "request_user_input", mcp: undefined, input })
  const next = () => press("\x1b[C")
  const back = () => press("\x1b[D")
  const submitAnswers = () => press("\x1b[13;5u")
  back()
  assert.match(panel(), /1\/3 · Color\s+Pick one/)
  assert.doesNotMatch(panel(), /↑↓|ctrl\+enter|ctrl\+x|tab other/)
  next()
  assert.match(panel(), /2\/3 · Files/)
  submitAnswers()
  assert.match(panel(), /1\/3 · Color/)
  assert.match(panel(), /Choose an option/)
  press("\x10")
  press("\x0e")
  press(" ")
  assert.match(panel(), /● Blue/)
  next()
  assert.match(panel(), /2\/3 · Files/)
  back()
  assert.match(panel(), /● Blue/)
  next()
  press(" ")
  assert.match(panel(), /\[x\] One/)
  press("\x0a")
  press("\x1b[B")
  press("\x0b")
  press(" ")
  press("\t")
  press("j")
  press("k")
  back()
  assert.match(panel(), /2\/3 · Files/)
  next()
  next()
  assert.match(panel(), /3\/3 · Notes\s+Describe it\s+Type notes/)
  press("a")
  press("\r")
  press("b")
  next()
  assert.match(panel(), /3\/3 · Notes/)
  press("\x1b[Z")
  assert.match(panel(), /2\/3 · Files/)
  submitAnswers()
  await setImmediate()
  assert.deepEqual(decisions.mock.calls.at(-1).arguments, ["test", "questions", {
    behavior: "allow", updatedInput: { ...input, answers: { Color: "Blue", Files: "One, Two, jk", Notes: "a\nb" } },
  }])
  assert.equal(editor.getText(), "z")
  editor.setText("")
  assert.match(panel(), /Thinking/)

  function child(title, status, parentAgentId = "test") {
    const subagent = {
      id: title, title, status, parentAgentId, provider: "claude", subtitle: "Opus",
      createdAt: "2026-12-15T18:46:40.797Z", updatedAt: "2026-12-15T18:46:58.397Z",
    }
    providerUpdate({ type: "agent.provider_subagents.update", payload: { kind: "upsert", subagent } })
  }
  for (const callId of ["spawn1", "spawn2", "wait1", "wait2"]) {
    const item = { type: "tool_call", name: "Sub-agent", callId, status: "completed", detail: { type: "sub_agent" } }
    receive({ event: { type: "timeline", item } })
  }
  child("Cedar", "running")
  child("Juniper", "running")
  child("Elsewhere", "running", "other")
  assert.match(output(), /› 2 agents/)
  assert.match(panel(), /2 subagents running/)
  assert.doesNotMatch(panel(), /Cedar/)
  press("\x1b]paseo;agents;0\x07")
  assert.match(panel(), / Cedar · Opus/)
  assert.match(panel(), /Juniper/)
  assert.doesNotMatch(panel(), /Elsewhere/)
  child("Cedar", "completed")
  assert.doesNotMatch(panel(), /Cedar/)
  assert.match(panel(), /1 subagent running/)
  child("Juniper", "completed")
  assert.doesNotMatch(panel(), /running|Juniper/)
  press("\x0f")
  assert.match(output(), / Cedar · Opus · completed · 17.6s/)
  assert.doesNotMatch(output(), /Sub-agent/)
  const agent = {
    id: "pine", title: "Pine", provider: "claude", model: "Sonnet", status: "running",
    labels: { "paseo.parent-agent-id": "test" }, pendingPermissions: [],
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  }
  managedUpdate({ type: "agent_update", payload: { kind: "upsert", agent } })
  assert.match(panel(), / Pine · Sonnet/)
  assert.equal(activity.render(28).filter(line => line.includes("Pine")).length, 1)
  press("\x13")
  assert.doesNotMatch(panel(), /Pine/)
  managedUpdate({ type: "agent_update", payload: { kind: "remove", agentId: "pine" } })
  assert.doesNotMatch(panel(), /subagent/)
  press("\x1b")
  assert.equal(cancel.mock.callCount(), 0)
  request("interrupted")
  cancel.mock.mockImplementationOnce(async () => { throw new Error("Cancel refused") })
  press("\x03")
  assert.deepEqual(cancel.mock.calls[0].arguments, ["test"])
  await setImmediate()
  assert.match(output(), /Cancel refused/)
  assert.match(panel(), /Allow/)
  assert.equal(editor.disableSubmit, true)
  press("\x03")
  receive({ event: { type: "turn_canceled" } })
  assert.doesNotMatch(panel(), /Allow/)

  const image = { bytes: Buffer.from("image"), mimeType: "image/png" }
  const uploaded = id => ({
    type: "uploaded_file", id, fileName: "image.png", mimeType: "image/png", size: 5, path: "/uploads/" + id + "/image.png",
  })
  const upload = t.mock.method(daemon, "uploadFile", async ({ bytes }) => ({
    file: uploaded(bytes.toString()), error: null,
  }))
  function requestPaste() {
    press("\x1b[118;5u")
    const request = write.mock.calls.at(-1).arguments[0]
    const id = request.match(/5522;type=read:id=([^;]+)/)[1]
    return status => press(`\x1b]5522;type=read:id=${id}:status=${status}\x1b\\`)
  }
  function paste({ bytes } = image) {
    const reply = requestPaste()
    reply("OK")
    for (const chunk of [bytes.subarray(0, 2), bytes.subarray(2)]) {
      reply("DATA:mime=aW1hZ2UvcG5n;" + chunk.toString("base64"))
    }
    reply("DONE")
  }
  const draft = () => stripTerminalSequences(composer.render(80).join("\n"))
  press("\x1b[200~what do you see \x1b[201~")
  paste()
  assert.match(draft(), /❯ what do you see \[Image #1\]/)
  assert.match(stripTerminalSequences(composer.render(25).join("\n")), /\n  .*\[Image #1\]/)
  press("\x1b[D")
  const other = { ...image, bytes: Buffer.from("other") }
  paste(other)
  assert.match(draft(), /what do you see \[Image #2\]\[Image #1\]/)
  press("\x7f")
  assert.match(draft(), /what do you see \[Image #1\]/)
  press("\x1b[45;5u")
  assert.match(draft(), /what do you see \[Image #2\]\[Image #1\]/)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(upload.mock.calls.map(call => call.arguments[0]), [
    { fileName: "image.png", ...other },
    { fileName: "image.png", ...image },
  ])
  assert.deepEqual(sent.at(-1), {
    text: "what do you see",
    attachments: [{ ...uploaded("other"), role: "image" }, { ...uploaded("image"), role: "image" }],
  })
  assert.match(output(), /what do you see \[Image #2\]\[Image #1\]/)
  assert.doesNotMatch(draft(), /Image #/)
  paste()
  press("\x1b[13;2u")
  await setImmediate()
  assert.deepEqual(sent.at(-1), {
    text: "", activeTurnBehavior: "queue", attachments: [{ ...uploaded("image"), role: "image" }],
  })

  // stopping during an upload must not start a new turn when the upload finishes.
  const beforeStop = sent.length
  paste()
  press("\x1b[13;5u")
  press("\x03")
  receive({ event: { type: "turn_canceled" } })
  await setImmediate()
  assert.equal(sent.length, beforeStop)
  assert.match(draft(), /❯ \[Image #1\]\s*\n/)
  paste()
  press("\x7f")
  assert.match(draft(), /❯ \[Image #1\]\s*\n/)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent.at(-1), { text: "", attachments: [{ ...uploaded("image"), role: "image" }] })
  receive({ event: { type: "turn_completed" } })

  paste()
  press("\x1b[D")
  press("\x1b[3~")
  assert.equal(editor.getText(), "")
  press("\x1b[200~literal [Image #1]\x1b[201~")
  press("\x1b[13;5u")
  assert.equal(sent.at(-1), "literal [Image #1]")
  receive({ event: { type: "turn_completed" } })

  paste()
  press("d")
  press("\x03")
  assert.equal(editor.getText(), "")
  assert.doesNotMatch(draft(), /Image #/)
  upload.mock.mockImplementationOnce(async () => ({ file: null, error: "Upload denied" }))
  paste()
  press("\x1b[13;5u")
  await setImmediate()
  assert.match(output(), /Upload denied/)
  assert.equal(sent.at(-1), "literal [Image #1]")
  assert.match(draft(), /❯ \[Image #1\]/)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent.at(-1), { text: "", attachments: [{ ...uploaded("image"), role: "image" }] })
  receive({ event: { type: "turn_completed" } })

  const late = requestPaste()
  press("e")
  press("\x03")
  late("DATA:mime=aW1hZ2UvcG5n;aW1hZ2U=")
  late("DONE")
  assert.equal(editor.getText(), "e")
  requestPaste()("EPERM")
  assert.match(output(), /EPERM/)
  press("\x1b[13;5u")
  assert.equal(sent.at(-1), "e")
  receive({ event: { type: "turn_completed" } })
  const error = t.mock.method(console, "error", () => {})
  receive({ event: { type: "error", error: "Lost timeline" } })
  assert.equal(close.mock.callCount(), 1)
  assert.equal(editor.onSubmit, undefined)
  assert.match(error.mock.calls[0].arguments.join(" "), /Lost timeline/)
  const writes = write.mock.calls.map(call => call.arguments[0]).join("")
  assert.doesNotMatch(writes, /\x1b\[\?(?:1000|1002|1003|1006|1049)h/)
})

test("preserve provider choices and use the one-time action for approval", () => {
  const actions = [
    { id: "always", behavior: "allow", label: "Allow for this session" },
    { id: "once", behavior: "allow", label: "Allow once" },
    { id: "deny", behavior: "deny", label: "Reject" },
  ]
  const sent = []
  const panel = new Permission({ name: "Read", actions }, async action => sent.push(action), () => {})
  const lines = panel.render(18)
  assert.ok(lines.every(line => visibleWidth(line) <= 18))
  assert.match(stripTerminalSequences(panel.render(100).join("\n")), /Allow once \[ctrl\+y\]/)
  panel.handleKey("\x19")
  assert.deepEqual(sent, [{ behavior: "allow", selectedActionId: "once" }])
})

test("leave unrecognized question formats for Paseo", () => {
  const question = new Permission({ name: "Choose", kind: "question" }, assert.fail, () => {})
  assert.match(question.render(80).join("\n"), /Open Paseo to answer/)
  assert.equal(question.handleKey("\x19"), false)
})

test("replace a single selection with a custom answer and keep it for retry", async () => {
  const input = { questions: [
    { header: "Provider", question: "Pick one", options: [{ label: "Claude" }], allowOther: true },
  ] }
  const sent = []
  const panel = new Permission({ kind: "question", name: "AskUserQuestion", input }, async response => {
    sent.push(response)
    if (sent.length === 1) throw new Error("Try again")
  }, () => {})
  panel.handleKey(" ")
  panel.handleKey("\t")
  for (const key of "Gemini") panel.handleKey(key)
  panel.handleKey("\x1b[13;5u")
  await setImmediate()
  assert.match(panel.render(60).join("\n"), /Try again/)
  panel.handleKey("\x1b[13;5u")
  const expected = { behavior: "allow", updatedInput: { ...input, answers: { Provider: "Gemini" } } }
  assert.deepEqual(sent, [expected, expected])
})

test("dismiss required questions and submit an empty answer for optional text", () => {
  for (const allowEmpty of [false, true]) {
    const input = { questions: [{ header: "Note", question: "Comment?", options: [], allowEmpty }] }
    const sent = []
    const panel = new Permission({ kind: "question", name: "Question", input }, async response => sent.push(response), () => {})
    panel.handleKey("x")
    panel.handleKey("\x18")
    assert.deepEqual(sent, [allowEmpty
      ? { behavior: "allow", updatedInput: { ...input, answers: { Note: "" } } }
      : { behavior: "deny", message: "Dismissed by user" }])
  }
})

test("show only the subagent information that Paseo supplies", () => {
  const child = { id: "cedar", title: "Cedar", provider: "codex" }
  assert.equal(agentLabel(providerChild(child)), " Cedar")
  assert.equal(agentLabel(providerChild({ ...child, provider: "antigravity" })), " Cedar")
  assert.equal(agentLabel(providerChild({ ...child, subtitle: "Research" })), " Cedar · Research")
  assert.equal(agentLabel(providerChild({ ...child, provider: "gemini" })), "Cedar · gemini")
})

test("expand full tool output across updates and turns", () => {
  const chat = new Transcript(() => {})
  const tool = { callId: "1", name: "Read", status: "running", detail: { type: "read", filePath: "notes" } }
  const render = () => stripTerminalSequences(chat.render(60).join("\n"))
  chat.tool(tool)
  chat.toggle("output")
  assert.match(render(), /Waiting for output/)
  const content = Array.from({ length: 35 }, (_, i) => `line ${i + 1}`).join("\n")
  chat.tool({ ...tool, status: "completed", detail: { ...tool.detail, content } })
  assert.match(render(), /line 35/)
  assert.doesNotMatch(render(), /Waiting for output/)
  chat.endTurn()
  chat.message("next")
  chat.tool(tool)
  assert.match(render(), /Waiting for output/)
  chat.toggle("calls")
  assert.match(render(), /Read notes/)
  assert.doesNotMatch(render(), /line 35|Waiting for output/)
  chat.toggle("calls")
  assert.doesNotMatch(render(), /Read notes/)
})

test("render streamed local PNGs between replies with Kitty graphics", t => {
  const dir = mkdtempSync(tmpdir() + "/chat-")
  t.after(() => rmSync(dir, { recursive: true }))
  const file = pathToFileURL(dir + "/a plot.png")
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
  writeFileSync(file, png, "base64")
  const chat = new Transcript(() => {})
  chat.assistant("before\n\n![Image](")
  chat.assistant(file.href + ")\n\nafter")
  chat.assistant("\n\n![missing](" + file.href + ".png)")
  const lines = chat.render(160).filter(line => line.trim())
  assert.match(lines[0], /before/)
  const placement = /^( *)\x1b_G[^;]*,c=(\d+),r=(\d+)/.exec(lines[1])
  assert.ok(placement && lines[1].includes(png))
  assert.ok(Number(placement[2]) <= 60 && Number(placement[3]) <= 18)
  assert.equal(placement[1].length, Math.floor((160 - Number(placement[2])) / 2))
  assert.match(lines[2], /after/)
  assert.equal(stripTerminalSequences(lines.at(-1)).trim(), `[File ${dir}/a plot.png.png not found]`)
})
