import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import {
  Container, Editor, KeybindingsManager, Markdown, ProcessTerminal,
  setKeybindings, Text, TuiMainScreen, TUI_KEYBINDINGS,
} from "@earendil-works/pi-tui"
import { Chalk } from "chalk"
import { highlight, supportsLanguage } from "cli-highlight"
import { editorKeys, provider } from "./config.ts"

export const color = new Chalk({ level: 1 })

class Prompt extends Editor {
  override render(width: number) {
    const lines = super.render(width)
    lines[1] = color.cyan.bold("❯ ") + lines[1].slice(2)
    return lines
  }
}

setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, editorKeys))

export const ui = new TuiMainScreen(new ProcessTerminal())
export const transcript = new Container()
export const activity = new Container()
export const editor = new Prompt(ui, {
  borderColor: color.gray,
  selectList: {
    selectedPrefix: color.cyan,
    selectedText: color.bold,
    description: color.dim,
    scrollInfo: color.dim,
    noMatch: color.dim,
  },
}, { paddingX: 2 })

const status = new Text("", 1, 0)
ui.addChild(transcript)
ui.addChild(activity)
ui.addChild(editor)
ui.addChild(status)
ui.setFocus(editor)

const script = fileURLToPath(new URL("../../config/agents/statusline.py", import.meta.url))

export function refreshStatus(model = provider.split("/")[1], context?: number) {
  const child = execFile("uv", ["run", "--no-project", "--offline", "--no-cache", script], (error, stdout) => {
    status.setText(error ? color.red(error.message) : stdout.trimEnd())
    ui.requestRender()
  })
  child.stdin!.end(JSON.stringify({
    cwd: process.cwd(),
    model: { display_name: model },
    context_window: { used_percentage: context },
  }))
}

export function message(text: string) {
  transcript.addChild(new Text("\n" + text, 0, 0))
  ui.requestRender()
}

export function reply() {
  const block = new Markdown("", 2, 0, {
    heading: color.bold.cyan,
    link: color.underline,
    linkUrl: color.cyan,
    code: color.yellow,
    codeBlock: color.green,
    codeBlockBorder: color.gray,
    highlightCode(code, language) {
      if (!language || !supportsLanguage(language)) return code.split("\n")
      return highlight(code, { language, ignoreIllegals: true }).split("\n")
    },
    quote: color.italic,
    quoteBorder: color.gray,
    hr: color.gray,
    listBullet: color.cyan,
    bold: color.bold,
    italic: color.italic,
    strikethrough: color.strikethrough,
    underline: color.underline,
  })
  transcript.addChild({
    invalidate: () => block.invalidate(),
    render(width) {
      const [first = "", ...rest] = block.render(width)
      return ["", color.green("● ") + first.slice(2), ...rest]
    },
  })
  let text = ""
  return (chunk: string) => {
    text += chunk
    block.setText(text)
    ui.requestRender()
  }
}
