import { Container, Text } from "@earendil-works/pi-tui"
import { clean, color, markdown, prompt } from "./style.ts"
import type { Subagent } from "./subagents.ts"
import { ToolGroup, type Detail, type Tool } from "./tools.ts"

export class Transcript extends Container {
  private redraw: () => void
  private detail: Detail = "summary"
  private groups = new Map<string, ToolGroup>()
  private childGroups = new Map<string, ToolGroup>()
  private userMessageIds = new Set<string>()
  private append?: (chunk: string) => void
  private messageId?: string

  constructor(redraw: () => void) {
    super()
    this.redraw = redraw
  }

  toggle(detail: Detail) {
    this.detail = this.detail === detail ? "summary" : detail
    this.redraw()
  }

  assistant(text: string, id?: string) {
    // paseo prefixes a new codex message with a markdown rule.
    const chunk = text.replace(/^\n\n---\n\n/, "")
    if (text !== chunk || (id && id !== this.messageId)) this.append = undefined
    this.messageId = id
    if (chunk) {
      this.append ??= this.reply()
      this.append(chunk)
    }
  }

  tool(tool: Tool | Subagent) {
    const index = tool.type === "child" ? this.childGroups : this.groups
    let group = index.get(tool.callId)
    if (!group) {
      const last = this.children.at(-1)
      group = last instanceof ToolGroup ? last : new ToolGroup(() => this.detail)
      if (group !== last) this.addChild(group)
      index.set(tool.callId, group)
      this.append = undefined
    }
    group.update(tool)
    this.redraw()
  }

  endTurn() {
    this.append = undefined
    this.messageId = undefined
    this.groups.clear()
  }

  override clear() {
    super.clear()
    this.endTurn()
    this.childGroups.clear()
    this.userMessageIds.clear()
    this.detail = "summary"
  }

  message(text: string) {
    this.addChild(new Text("\n" + text, 0, 0))
    this.redraw()
  }

  userMessage(text: string, id?: string) {
    // local submissions, history, and live updates can all carry the same prompt.
    if (id) {
      if (this.userMessageIds.has(id)) return
      this.userMessageIds.add(id)
    }
    // split streaming replies around a steer without losing running tool calls.
    this.append = undefined
    const first = this.children.length === 0
    const styled = clean(text).replace(/(?<!`)`([^`\n]+)`(?!`)/g, (_, code) => color.blue(code))
    const block = new Text(styled, 2, 0)
    this.addChild({
      invalidate: () => block.invalidate(),
      render(width) {
        const lines = block.render(width).map((line, index) =>
          color.bgGray(index === 0 ? prompt + line.slice(2) : line)
        )
        return [first ? color.gray("─".repeat(width)) : "", ...lines]
      },
    })
    this.redraw()
  }

  completed(start: number) {
    const seconds = Math.round((performance.now() - start) / 1000)
    const duration = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
    const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    this.message(color.dim(`✻ Worked for ${duration} · done ${time}`))
  }

  private reply() {
    const block = markdown("", 2)
    this.addChild({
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
      block.setText(clean(text))
      this.redraw()
    }
  }
}
