import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setKittyProtocolActive, stripTerminalSequences } from "@earendil-works/pi-tui"

test("complete @ paths from the chat working directory with tab", async t => {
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
  const { initialModel } = await import("./config.ts")
  editor.setCommandSource(initialModel)
  t.mock.method(ui.terminal, "start", () => {})
  t.mock.method(ui.terminal, "stop", () => {})
  t.mock.method(ui.terminal, "write", () => {})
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
  const menu = () => editor.render(100).slice(3).map(stripTerminalSequences)
  const previous = menu()
  editor.handleInput(".")
  assert.deepEqual(menu(), previous)
  await t.waitFor(() => assert.ok(!menu().join("").includes("notes.md")))
  assert.match(menu().join(""), /src\/example\.ts/)
  assert.equal(menu().length, previous.length)
  editor.handleInput("\x7f")
  assert.equal(menu().length, previous.length)
  await t.waitFor(() => assert.deepEqual(menu(), previous))
  editor.handleInput("\x0b")
  editor.handleInput("\x0a")
  editor.handleInput("\x0e")
  editor.handleInput("\t")
  assert.equal(editor.getText(), 'read @"src/example notes.md" ')
  assert.equal(submit.mock.callCount(), 0)

  await type("and @example.ts")
  editor.handleInput("\t")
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

test("keep any prompt's autocomplete menu stable while matches change", async t => {
  const { createPrompt, ui } = await import("./ui.ts")
  t.mock.method(ui, "requestRender", () => {})
  const prompt = createPrompt()
  const applyCompletion = t.mock.fn()
  prompt.setAutocompleteProvider({
    triggerCharacters: ["#"],
    async getSuggestions([prefix]) {
      const matches = ["#alpha", "#beta"].filter(value => prefix && value.startsWith(prefix))
      return { prefix, items: matches.map(value => ({ value, label: value })) }
    },
    applyCompletion,
  })
  const render = () => prompt.render(100).map(stripTerminalSequences)
  prompt.handleInput("#")
  await t.waitFor(() => assert.match(render().join(""), /#beta/))
  const previous = render()
  prompt.handleInput("a")
  assert.deepEqual(render().slice(3), previous.slice(3))
  prompt.handleMouse({ type: "click", button: "left", x: 4, y: 3, width: 100 })
  assert.equal(applyCompletion.mock.callCount(), 0)
  await t.waitFor(() => assert.doesNotMatch(render().join(""), /#beta/))
  assert.match(render().join(""), /#alpha/)
  assert.equal(render().length, previous.length)

  prompt.handleInput("\x15")
  await t.waitFor(() => assert.equal(prompt.isShowingAutocomplete(), false))
})
