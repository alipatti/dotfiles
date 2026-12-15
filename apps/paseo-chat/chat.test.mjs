import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { CURSOR_MARKER, ProcessTerminal, setKittyProtocolActive, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui"
import { clipboard } from "./clipboard.ts"
import { api, daemon } from "./daemon.ts"
import { Permission } from "./permissions.ts"
import { ChatScreen } from "./screen.ts"
import { providerChild } from "./subagents.ts"
import { agentLabel, ToolGroup } from "./tools.ts"
import { activity, composer, editor, status, transcript, ui } from "./ui.ts"

test("pull scrollback into the gap after a panel shrinks in kitty", t => {
  const terminal = new ProcessTerminal()
  Object.defineProperties(terminal, { rows: { value: 8 }, columns: { value: 40 } })
  for (const name of ["start", "stop", "hideCursor", "showCursor"]) t.mock.method(terminal, name, () => {})
  const writes = t.mock.method(terminal, "write", () => {})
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

test("send multiline prompts to one agent and interrupt a follow-up", async t => {
  let press, receive, providerUpdate, managedUpdate, usageUpdate, agentUpdate
  t.mock.method(api, "observeEvents", ([event]) => ({
    subscribe({ update }) {
      if (event === "status.usage_report_changed") usageUpdate = update
      else providerUpdate = update
    },
    ready: Promise.resolve(),
  }))
  t.mock.method(daemon, "observeAgents", ({ filter }) => ({
    subscribe({ update }) {
      if (filter.query) agentUpdate = update
      else managedUpdate = update
    },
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
    timeline: {
      subscribe(handler) {
        receive = handler
        return { ready: Promise.resolve() }
      },
    },
    send: async (text, options) => sent.push(options ? { text, ...options } : text),
  }))
  const createWorkspace = t.mock.method(api.workspaces, "create", async () => ({ agents: { create } }))
  t.mock.method(daemon, "connect", async () => {})
  const cancel = t.mock.method(daemon, "cancelAgent", async () => {})
  const close = t.mock.method(daemon, "close", async () => {})
  t.mock.method(ui.terminal, "start", handler => { press = handler })
  t.mock.method(ui.terminal, "stop", () => {})
  const write = t.mock.method(ui.terminal, "write", () => {})
  setKittyProtocolActive(true)
  await import("./chat.ts")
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
  assert.match(footer(), /Gemini 65% \(258k\) \|  17%/)
  const updated = structuredClone(report)
  updated.report.windows[0].usedPct = 22
  usageUpdate({ type: "status", payload: { status: "usage_report_changed", report: updated } })
  assert.match(footer(), / 22%/)
  const weekly = {
    ...report, id: "weekly", sourceId: "codex", sourceLabel: "Codex",
    report: { status: "available", windows: [{ id: "week", label: "Weekly", shortLabel: "wk", usedPct: 95 }] },
  }
  usageUpdate({ type: "status", payload: { status: "usage_report_changed", report: weekly } })
  assert.match(status.render(120).join("\n"), /\x1b\[90m.*Gemini.* 22% \|  \x1b\[31m95%\x1b\[39m/)
  assert.match(status.render(34).join("\n"), /\x1b\[90m 22% \|  \x1b\[31m95%\x1b\[39m/)
  const lines = transcript.render(80)
  assert.equal(lines[0], editor.render(80)[0])
  assert.deepEqual(lines.map(line => stripTerminalSequences(line).trimEnd()), ["─".repeat(80), "❯ a", "  b"])
  for (const line of lines.slice(1)) {
    assert.match(line, /\x1b\[100m/)
    assert.equal(visibleWidth(line), 80)
  }
  assert.equal(ui.getShowHardwareCursor(), true)
  assert.ok(write.mock.calls.some(call => call.arguments[0] === "\x1b[6 q"))

  for (const text of ["**he", "llo**"]) {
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
  assert.match(output(), /› 2 commands/)
  assert.doesNotMatch(output(), /pwd/)
  assert.match(output(), /● Use wc\./)
  assert.match(output(), /✻ Worked for \d+s · done /)
  assert.match(transcript.render(80).join("\n"), /\x1b\[34mwc/)

  // start the transcript several rows below the top of the terminal
  const offset = 4
  function click(label) {
    ui.renderNow()
    const { hardwareCursorRow } = ui.captureRenderState()
    const header = output().split("\n").findIndex(line => line.includes(label))
    assert.notEqual(header, -1)
    press(`\x1b[<0;5;${offset + header + 1}M`)
    press(`\x1b[<0;5;${offset + header + 1}m`)
    assert.equal(write.mock.calls.at(-1).arguments[0], "\x1b[6n")
    press(`\x1b[${offset + hardwareCursorRow + 1};3R`)
  }
  click("2 commands")
  assert.match(output(), /› 2 commands/)
  assert.match(output(), /pwd · completed/)
  assert.match(output(), /wc -l test · completed/)
  click("pwd")
  assert.match(output(), /exit: 0\s+\/tmp/)
  assert.doesNotMatch(output(), /3 test/)
  click("wc -l test")
  click("pwd")
  assert.match(output(), /3 test/)
  assert.doesNotMatch(output(), /\/tmp/)
  click("2 commands")
  assert.doesNotMatch(output(), /pwd/)
  press("\x0f")
  assert.match(output(), /pwd · completed/)
  press("\x0f")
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
  ui.renderNow()
  const state = ui.captureRenderState()
  const row = state.previousLines.findIndex(line => line.includes("Deny"))
  assert.ok(row >= 0)
  const column = stripTerminalSequences(state.previousLines[row]).indexOf("Deny")
  press(`\x1b[<0;${column + 1};${row + 1}m`)
  press(`\x1b[${state.hardwareCursorRow + 1};3R`)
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
  ui.renderNow()
  const list = ui.captureRenderState()
  const one = list.previousLines.findIndex(line => line.includes("[ ] One"))
  assert.ok(one >= 0)
  press(`\x1b[<0;6;${one + 1}m`)
  press(`\x1b[${list.hardwareCursorRow + 1};3R`)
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
  ui.renderNow()
  const { hardwareCursorRow, previousLines } = ui.captureRenderState()
  const spinner = previousLines.findIndex(line => line.includes("2 subagents running"))
  press(`\x1b[<0;2;${spinner + 1}m`)
  press(`\x1b[${hardwareCursorRow + 1};3R`)
  assert.match(panel(), / Cedar · Opus/)
  assert.match(panel(), /Juniper/)
  assert.doesNotMatch(panel(), /Elsewhere/)
  child("Cedar", "completed")
  assert.doesNotMatch(panel(), /Cedar/)
  assert.match(panel(), /1 subagent running/)
  child("Juniper", "completed")
  assert.match(panel(), /No running subagents/)
  press("\x0f")
  assert.match(output(), / Cedar · Opus · completed · 17.6s/)
  assert.doesNotMatch(output(), /Sub-agent/)
  const providerTimeline = t.mock.method(daemon, "fetchProviderSubagentTimeline", async (parent, id) => {
    assert.equal(parent, "test")
    return { rows: id === "Cedar"
      ? [{ item: { type: "user_message", text: "Wait ten seconds.\nThen reply." } }]
      : [{ item: { type: "assistant_message", text: "Ready" } },
         { item: { type: "user_message", text: "Later follow-up" } }] }
  })
  click("Cedar · Opus")
  await setImmediate()
  assert.match(output(), /Prompt\s+Wait ten seconds\.\s+Then reply\./)
  click("Cedar · Opus")
  click("Cedar · Opus")
  assert.equal(providerTimeline.mock.callCount(), 1)
  click("Juniper · Opus")
  await setImmediate()
  assert.match(output(), /Paseo did not include the prompt/)
  assert.match(output(), /Output\s+Ready/)
  assert.doesNotMatch(output(), /Later follow-up/)
  let stream
  const stop = t.mock.fn()
  const subscribe = t.mock.method(daemon, "subscribeAgentTimeline", (id, listener) => {
    assert.equal(id, "pine")
    stream = listener
    return Object.assign(stop, { ready: Promise.resolve() })
  })
  const agent = {
    id: "pine", title: "Pine", provider: "claude", model: "Sonnet", status: "running",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  }
  managedUpdate({ type: "agent_update", payload: { kind: "upsert", agent } })
  assert.match(panel(), / Pine · Sonnet/)
  const entries = [{ item: { type: "user_message", text: "Task for pine" } }]
  t.mock.method(daemon, "fetchAgentTimeline", async () => ({ entries, window: { maxSeq: entries.length } }))
  click("Pine · Sonnet")
  await setImmediate()
  assert.match(output(), /Task for pine/)
  function emit(item) {
    entries.push({ item })
    stream({ type: "agent_stream", payload: { seq: entries.length, event: { type: "timeline", item } } })
  }
  emit({ type: "tool_call", name: "shell", status: "running" })
  assert.match(output(), /shell · running/)
  function clickRunningChild() {
    ui.renderNow()
    const state = ui.captureRenderState()
    const y = state.previousLines.findLastIndex(line => line.includes("Pine · Sonnet"))
    press(`\x1b[<0;6;${y + 1}m`)
    press(`\x1b[${state.hardwareCursorRow + 1};3R`)
  }
  clickRunningChild()
  assert.equal(subscribe.mock.callCount(), 1)
  assert.match(panel(), /shell · running/)
  emit({ type: "assistant_message", text: "Checking `file.ts`" })
  assert.match(panel(), /Output\s+Checking file.ts/)
  assert.match(output(), /Output\s+Checking file.ts/)
  assert.match(transcript.render(80).join("\n"), /\x1b\[34mfile.ts/)
  clickRunningChild()
  assert.equal(stop.mock.callCount(), 0)
  assert.doesNotMatch(panel(), /Checking file.ts/)
  press("\x0f")
  assert.equal(stop.mock.callCount(), 1)
  assert.doesNotMatch(output(), /Checking file.ts/)
  press("\x0f")
  await setImmediate()
  emit({ type: "assistant_message", text: "\n\n---\n\nAll clear." })
  assert.match(output(), /All clear\./)
  emit({ type: "assistant_message", text: "\n\n" + "more\n".repeat(12) + "Newest line" })
  assert.match(output(), /Newest line\s+› Show \d+ earlier lines/)
  assert.doesNotMatch(output(), /Checking file.ts/)
  click("earlier lines")
  assert.match(output(), /Checking file.ts/)
  entries.push({ item: { type: "assistant_message", text: " Final report." } })
  managedUpdate({ type: "agent_update", payload: { kind: "remove", agentId: "pine" } })
  await setImmediate()
  assert.equal(stop.mock.callCount(), 2)
  assert.match(output(), /Final report\./)
  assert.doesNotMatch(panel(), /Pine/)
  press("\x1b")
  assert.equal(cancel.mock.callCount(), 0)
  request("interrupted")
  press("\x03")
  assert.deepEqual(cancel.mock.calls[0].arguments, ["test"])
  assert.doesNotMatch(panel(), /Allow/)
  receive({ event: { type: "turn_canceled" } })

  const image = { bytes: Buffer.from("image"), mimeType: "image/png" }
  const uploaded = id => ({
    type: "uploaded_file", id, fileName: "image.png", mimeType: "image/png", size: 5, path: "/uploads/" + id + "/image.png",
  })
  const upload = t.mock.method(daemon, "uploadFile", async ({ bytes }) => ({
    file: uploaded(bytes.toString()), error: null,
  }))
  const read = t.mock.method(clipboard, "readImage", async () => image)
  const paste = async () => {
    press("\x1b[118;5u")
    await setImmediate()
  }
  const draft = () => stripTerminalSequences(composer.render(80).join("\n"))
  press("\x1b[200~what do you see \x1b[201~")
  await paste()
  assert.match(draft(), /❯ what do you see \[Image #1\]/)
  assert.match(stripTerminalSequences(composer.render(25).join("\n")), /\n  .*\[Image #1\]/)
  press("\x1b[D")
  const other = { ...image, bytes: Buffer.from("other") }
  read.mock.mockImplementationOnce(async () => other)
  await paste()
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
  receive({ event: { type: "turn_completed" } })

  await paste()
  assert.match(draft(), /❯ \[Image #1\]\s*\n/)
  await paste()
  press("\x7f")
  assert.match(draft(), /❯ \[Image #1\]\s*\n/)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent.at(-1), { text: "", attachments: [{ ...uploaded("image"), role: "image" }] })
  receive({ event: { type: "turn_completed" } })

  await paste()
  press("\x1b[D")
  press("\x1b[3~")
  assert.equal(editor.getText(), "")
  press("\x1b[200~literal [Image #1]\x1b[201~")
  press("\x1b[13;5u")
  assert.equal(sent.at(-1), "literal [Image #1]")
  receive({ event: { type: "turn_completed" } })

  await paste()
  press("d")
  press("\x03")
  assert.equal(editor.getText(), "")
  assert.doesNotMatch(draft(), /Image #/)
  upload.mock.mockImplementationOnce(async () => ({ file: null, error: "Upload denied" }))
  await paste()
  press("\x1b[13;5u")
  await setImmediate()
  assert.match(output(), /Upload denied/)
  assert.equal(sent.at(-1), "literal [Image #1]")

  read.mock.mockImplementation(async () => { throw new Error("Clipboard denied") })
  press("e")
  await paste()
  assert.match(output(), /Clipboard denied/)
  press("\x1b[13;5u")
  assert.equal(sent.at(-1), "e")
  receive({ event: { type: "turn_completed" } })
  press("\x04")
  assert.equal(close.mock.callCount(), 1)
  assert.ok(write.mock.calls.some(call => call.arguments[0].includes("\x1b[?1000l")))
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

test("keep a tool open as output arrives and expand a long preview", () => {
  const group = new ToolGroup(() => {})
  const tool = { callId: "1", name: "Read", status: "running", detail: { type: "read", filePath: "notes" } }
  group.update(tool)
  group.toggle()
  const render = () => group.render(60).map(stripTerminalSequences)
  function click(label) {
    const lines = render()
    const y = lines.findIndex(line => line.includes(label))
    assert.notEqual(y, -1)
    group.handleMouse({ y, width: 60, height: lines.length })
  }
  click("notes")
  assert.match(render().join("\n"), /Waiting for output/)
  const content = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join("\n")
  group.update({ ...tool, status: "completed", detail: { ...tool.detail, content } })
  assert.doesNotMatch(render().join("\n"), /line 15/)
  click("Show 5 more lines")
  assert.match(render().join("\n"), /line 15/)
  click("Show less")
  assert.doesNotMatch(render().join("\n"), /line 15/)
})
