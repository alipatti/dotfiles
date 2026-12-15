import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setKittyProtocolActive, stripTerminalSequences } from "@earendil-works/pi-tui"

test("complete @ paths from the chat working directory with tab or a click", async t => {
  const cwd = process.cwd()
  const root = await mkdtemp(join(tmpdir(), "paseo-complete-"))
  t.after(async () => {
    process.chdir(cwd)
    await rm(root, { recursive: true })
  })
  process.chdir(root)
  await mkdir(".git")
  await mkdir("src")
  await writeFile(".gitignore", "*.ignore\n")
  await writeFile("src/example.ts", "")
  await writeFile("src/example notes.md", "")
  await writeFile("src/example.ignore", "")

  const { editor, ui } = await import("./ui.ts")
  t.mock.method(ui.terminal, "start", () => {})
  t.mock.method(ui.terminal, "stop", () => {})
  const write = t.mock.method(ui.terminal, "write", () => {})
  setKittyProtocolActive(true)
  ui.start()
  t.after(() => ui.stop())
  const submit = t.mock.fn()
  editor.onSubmit = submit
  async function type(text) {
    for (const key of text) editor.handleInput(key)
    await t.waitFor(() => assert.ok(editor.isShowingAutocomplete()))
    ui.renderNow()
    return ui.captureRenderState().previousLines.map(stripTerminalSequences)
  }

  const lines = await type("read @example")
  assert.ok(lines.some(line => line.includes("src/example.ts")))
  assert.ok(!lines.some(line => line.includes("example.ignore")))
  assert.ok(write.mock.calls.some(call => call.arguments[0].includes("\x1b[?1000h")))
  editor.handleInput("\x0b")
  editor.handleInput("\x0a")
  editor.handleInput("\x0e")
  editor.handleInput("\t")
  assert.equal(editor.getText(), 'read @"src/example notes.md" ')
  assert.equal(submit.mock.callCount(), 0)

  const next = await type("and @example.ts")
  const row = next.findIndex(line => line.includes("src/example.ts"))
  assert.ok(row >= 0)
  const { hardwareCursorRow } = ui.captureRenderState()
  ui.handleClick(`\x1b[<0;6;${row + 1}m`)
  ui.handleClick(`\x1b[${hardwareCursorRow + 1};3R`)
  assert.equal(editor.getText(), 'read @"src/example notes.md" and @src/example.ts ')
  assert.equal(editor.isShowingAutocomplete(), false)

  editor.setText("")
  await type("@")
  for (const key of "example.ts") editor.handleInput(key)
  editor.handleInput("\t")
  await t.waitFor(() => assert.equal(editor.getText(), "@src/example.ts "))

  editor.setText("")
  await type("@example")
  editor.handleInput("j")
  editor.handleInput("k")
  assert.equal(editor.getText(), "@examplejk")

  editor.setText("")
  await type("@example")
  editor.handleInput("\r")
  assert.equal(editor.getText(), "@example\n")
  assert.equal(editor.isShowingAutocomplete(), false)
  await type("@example")
  editor.handleInput("\x1b[13;5u")
  assert.deepEqual(submit.mock.calls[0].arguments, ["@example\n@example"])
})
