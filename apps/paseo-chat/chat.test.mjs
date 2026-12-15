import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { setKittyProtocolActive, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui"
import { api, daemon } from "./daemon.ts"
import { editor, transcript, ui } from "./ui.ts"

test("send multiline prompts to one agent and interrupt a follow-up", async t => {
  let press, receive
  const sent = []
  const create = t.mock.method(api.agents, "create", async () => ({
    id: "test",
    timeline: {
      subscribe(handler) {
        receive = handler
        return { ready: Promise.resolve() }
      },
    },
    send: async text => sent.push(text),
  }))
  t.mock.method(daemon, "connect", async () => {})
  const cancel = t.mock.method(daemon, "cancelAgent", async () => {})
  const close = t.mock.method(daemon, "close", async () => {})
  t.mock.method(ui.terminal, "start", handler => { press = handler })
  t.mock.method(ui.terminal, "stop", () => {})
  const write = t.mock.method(ui.terminal, "write", () => {})
  setKittyProtocolActive(true)
  await import("./chat.ts")

  press("a")
  press("\r")
  press("b")
  assert.equal(create.mock.callCount(), 0)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent, ["a\nb"])
  const lines = transcript.render(80)
  assert.deepEqual(lines.map(line => stripTerminalSequences(line).trimEnd()), ["", "❯ a", "  b"])
  for (const line of lines.slice(1)) {
    assert.match(line, /\x1b\[100m/)
    assert.equal(visibleWidth(line), 80)
  }
  assert.equal(ui.getShowHardwareCursor(), true)
  assert.ok(write.mock.calls.some(call => call.arguments[0] === "\x1b[6 q"))

  for (const text of ["**he", "llo**"]) {
    receive({ event: { type: "timeline", item: { type: "assistant_message", text } } })
  }
  function tool(callId, command, status) {
    const item = { type: "tool_call", name: "shell", callId, status, detail: { type: "shell", command } }
    receive({ event: { type: "timeline", item } })
  }
  tool("1", "pwd", "running")
  tool("1", "pwd", "completed")
  tool("2", "wc -l test", "completed")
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
  const { hardwareCursorRow } = ui.captureRenderState()
  const header = output().split("\n").findIndex(line => line.includes("2 commands"))
  press(`\x1b[<0;5;${offset + header + 1}M`)
  press(`\x1b[<0;5;${offset + header + 1}m`)
  assert.equal(write.mock.calls.at(-1).arguments[0], "\x1b[6n")
  press(`\x1b[${offset + hardwareCursorRow + 1};3R`)
  assert.match(output(), /› 2 commands/)
  assert.match(output(), /pwd · completed/)
  assert.match(output(), /wc -l test · completed/)
  ui.renderNow()
  press(`\x1b[<0;5;${offset + header + 1}m`)
  press(`\x1b[${offset + ui.captureRenderState().hardwareCursorRow + 1};3R`)
  assert.doesNotMatch(output(), /pwd/)
  press("\x0f")
  assert.match(output(), /pwd · completed/)
  press("\x0f")
  assert.doesNotMatch(output(), /pwd/)

  press("c")
  press("\x1b[13;5u")
  assert.deepEqual(sent, ["a\nb", "c"])
  assert.equal(create.mock.callCount(), 1)
  press("\x1b")
  assert.equal(cancel.mock.callCount(), 0)
  press("\x03")
  assert.deepEqual(cancel.mock.calls[0].arguments, ["test"])
  receive({ event: { type: "turn_canceled" } })

  press("d")
  press("\x03")
  assert.equal(editor.getText(), "")
  press("\x04")
  assert.equal(close.mock.callCount(), 1)
  assert.ok(write.mock.calls.some(call => call.arguments[0].includes("\x1b[?1000l")))
})
