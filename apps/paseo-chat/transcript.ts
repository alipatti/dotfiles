import { type Component, Text, type TuiMouseEvent } from "@earendil-works/pi-tui"
import { clean, color, markdown, prompt } from "./style.ts"
import type { Subagent } from "./subagents.ts"
import { ToolGroup, type Detail, type Tool } from "./tools.ts"

type Block = { component: Component, start: number, height: number }

export class Transcript implements Component {
  private blocks: Block[] = []
  private redraw: () => void
  private detail: Detail = "summary"
  private groups = new Map<string, ToolGroup>()
  private childGroups = new Map<string, ToolGroup>()
  private append?: (chunk: string) => void
  private messageId?: string

  constructor(redraw: () => void) {
    this.redraw = redraw
  }

  get canExpand() {
    return this.blocks.some(block => block.component instanceof ToolGroup)
  }

  toggle(detail: Detail) {
    this.detail = this.detail === detail ? "summary" : detail
    for (const { component } of this.blocks) {
      if (component instanceof ToolGroup) component.setDetail(this.detail)
    }
    this.redraw()
  }

  private addBlock(component: Component) {
    this.blocks.push({ component, start: 0, height: 0 })
  }

  invalidate() {
    for (const { component } of this.blocks) component.invalidate()
  }

  render(width: number) {
    const lines: string[] = []
    for (const block of this.blocks) {
      const part = block.component.render(width)
      block.start = lines.length
      block.height = part.length
      for (const line of part) lines.push(line)
    }
    return lines
  }

  private blockAt(row: number) {
    return this.blocks.find(block => row >= block.start && row < block.start + block.height)
  }

  // keep the same block and line visible across layout changes. if the
  // line disappears on collapse, fall back to the block's last line.
  anchorAt(row: number) {
    const block = this.blockAt(row)
    if (!block) return () => row
    const offset = row - block.start
    return () => block.start + Math.min(offset, Math.max(0, block.height - 1))
  }

  handleMouse(event: TuiMouseEvent) {
    const block = this.blockAt(event.y)
    if (!block) return
    return block.component.handleMouse?.({ ...event, y: event.y - block.start, height: block.height })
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
      const last = this.blocks.at(-1)?.component
      group = last instanceof ToolGroup ? last : new ToolGroup(this.detail)
      if (group !== last) this.addBlock(group)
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

  clear() {
    this.blocks = []
    this.endTurn()
    this.childGroups.clear()
    this.detail = "summary"
  }

  message(text: string) {
    this.addBlock(new Text("\n" + text, 0, 0))
    this.redraw()
  }

  userMessage(text: string) {
    const first = this.blocks.length === 0
    const styled = clean(text).replace(/(?<!`)`([^`\n]+)`(?!`)/g, (_, code) => color.blue(code))
    const block = new Text(styled, 2, 0)
    this.addBlock({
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
    this.addBlock({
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
