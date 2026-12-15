import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { setKittyProtocolActive, stripTerminalSequences } from "@earendil-works/pi-tui"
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
  t.mock.method(ui.terminal, "write", () => {})
  setKittyProtocolActive(true)
  await import("./chat.ts")

  press("a")
  press("\r")
  press("b")
  assert.equal(create.mock.callCount(), 0)
  press("\x1b[13;5u")
  await setImmediate()
  assert.deepEqual(sent, ["a\nb"])

  for (const text of ["**he", "llo**"]) {
    receive({ event: { type: "timeline", item: { type: "assistant_message", text } } })
  }
  receive({ event: { type: "turn_completed" } })
  assert.match(stripTerminalSequences(transcript.render(80).join("\n")), /● hello/)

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
})
