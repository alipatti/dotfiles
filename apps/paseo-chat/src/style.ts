import { Markdown, stripTerminalSequences } from "@earendil-works/pi-tui"
import { highlight, supportsLanguage } from "cli-highlight"
import { Chalk } from "chalk"

export const color = new Chalk({ level: 1 })
export const prompt = color.whiteBright("❯ ")
export const providerIcons = new Map([
  ["antigravity", ""],
  ["claude", ""],
  ["codex", ""],
])

export function markdown(text: string, padding: number) {
  return new Markdown(text, padding, 0, {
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
}

// a streamed chunk can end halfway through an escape sequence.
export function clean(text: string) {
  return stripTerminalSequences(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "")
}
