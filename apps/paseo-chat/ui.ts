import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import {
  Container, Editor, KeybindingsManager, Markdown, ProcessTerminal,
  setKeybindings, Text, TUI_KEYBINDINGS,
} from "@earendil-works/pi-tui"
import { highlight, supportsLanguage } from "cli-highlight"
import { editorKeys, provider } from "./config.ts"
import { ChatScreen } from "./screen.ts"
import { color } from "./style.ts"

const prompt = color.whiteBright("❯ ")

class Prompt extends Editor {
  override render(width: number) {
    const lines = super.render(width)
    lines[1] = prompt + lines[1].slice(2)
    return lines
  }
}

setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, editorKeys))

export const ui = new ChatScreen(new ProcessTerminal(), true)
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

const status = new Text("", 2, 0)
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

export function userMessage(text: string) {
  const styled = text.replace(/(?<!`)`([^`\n]+)`(?!`)/g, (_, code) => color.blue(code))
  const block = new Text(styled, 2, 0)
  transcript.addChild({
    invalidate: () => block.invalidate(),
    render(width) {
      const lines = block.render(width).map((line, index) =>
        color.bgGray(index === 0 ? prompt + line.slice(2) : line)
      )
      return ["", ...lines]
    },
  })
  ui.requestRender()
}

export function completed(start: number) {
  const seconds = Math.round((performance.now() - start) / 1000)
  const duration = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  message(color.dim(`✻ Worked for ${duration} · done ${time}`))
}

export function reply() {
  const block = new Markdown("", 2, 0, {
    heading: color.bold.cyan,
    link: color.underline,
    linkUrl: color.cyan,
    code: color.blue,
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
      const [first, ...rest] = block.render(width)
      if (!first) return []
      return ["", color.whiteBright("● ") + first.slice(2), ...rest]
    },
  })
  let text = ""
  return (chunk: string) => {
    text += chunk
    block.setText(text)
    ui.requestRender()
  }
}
