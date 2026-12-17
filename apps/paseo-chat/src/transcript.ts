import { readFileSync, statSync } from "node:fs"
import { Container, getPngDimensions, Image, Spacer, Text } from "@earendil-works/pi-tui"
import { clean, color, markdown, prompt } from "./style.ts"
import type { Subagent } from "./subagents.ts"
import { ToolGroup, type Detail, type Tool } from "./tools.ts"

class CenteredImage extends Image {
  override render(width: number) {
    const [first, ...rest] = super.render(width)
    // kitty's c parameter gives the actual width after scaling to fit the height.
    const columns = Number(/,c=(\d+)/.exec(first)?.[1] ?? width)
    return [" ".repeat(Math.floor((width - columns) / 2)) + first, ...rest]
  }
}

function localImage(source: string) {
  try {
    const file = new URL(source)
    const stat = statSync(file)
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return
    const data = readFileSync(file, "base64")
    const size = getPngDimensions(data)
    if (size?.widthPx && size.heightPx) {
      return new CenteredImage(data, "image/png", { fallbackColor: color.dim }, {
        maxWidthCells: 60, maxHeightCells: 18,
      }, size)
    }
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT" && "path" in error) {
      return new Text(color.dim(`[File ${clean(String(error.path))} not found]`), 2, 0)
    }
  }
}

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
    let block = this.replyText()
    let text = ""
    return (chunk: string) => {
      text += chunk
      // paseo sends viewed images as standalone markdown, sometimes split across chunks.
      let start = 0
      for (const match of text.matchAll(/^!\[[^\]\n]*\]\((file:\/\/\/[^\n]+?\.png)\)$/gim)) {
        const image = localImage(match[1])
        if (!image) continue
        block.setText(clean(text.slice(start, match.index).trimEnd()))
        this.addChild(new Spacer(1))
        this.addChild(image)
        block = this.replyText()
        start = match.index + match[0].length
      }
      if (start) text = text.slice(start).trimStart()
      block.setText(clean(text))
      this.redraw()
    }
  }

  private replyText() {
    const block = markdown("", 2)
    this.addChild({
      invalidate: () => block.invalidate(),
      render(width) {
        const [first, ...rest] = block.render(width)
        if (!first) return []
        return ["", color.whiteBright("● ") + first.slice(2), ...rest]
      },
    })
    return block
  }
}
