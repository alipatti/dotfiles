import { Container, stripTerminalSequences, Text, truncateToWidth, type TuiMouseEvent } from "@earendil-works/pi-tui"
import type { PaseoAgentTimelineEvent } from "@getpaseo/client"
import { color, providerIcons } from "./style.ts"
import { initialPrompt, type Subagent } from "./subagents.ts"

type Timeline = Extract<PaseoAgentTimelineEvent["event"], { type: "timeline" }>
export type Tool = Extract<Timeline["item"], { type: "tool_call" }>
type Row = Tool | Subagent

export function agentLabel(child: Subagent) {
  const icon = providerIcons.get(child.provider)
  const name = icon ? `${icon} ${child.name}` : child.name
  return [name, !icon && child.provider, child.model ?? child.subtitle].filter(Boolean).join(" · ")
}

function duration(child: Subagent) {
  const seconds = (Date.parse(child.updatedAt) - Date.parse(child.createdAt)) / 1000
  return seconds < 60 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`
}

function describe({ name, detail }: Tool): [string, string] {
  switch (detail.type) {
    case "shell": return ["command", detail.command]
    case "read": return ["file read", `${name} ${detail.filePath}`]
    case "edit": return ["edit", `${name} ${detail.filePath}`]
    case "write": return ["write", `${name} ${detail.filePath}`]
    case "search": return ["search", `${name} ${detail.query}`]
    case "fetch": return ["fetch", detail.url]
    case "sub_agent": return ["agent action", detail.description ?? name]
    case "plain_text": return [name, detail.label ?? name]
    default: return [name, name]
  }
}

function output(detail: Tool["detail"]) {
  switch (detail.type) {
    case "shell": return [
      detail.cwd && `cwd: ${detail.cwd}`,
      detail.exitCode != null && `exit: ${detail.exitCode}`,
      detail.output,
    ]
    case "read":
    case "write": return [detail.content]
    case "edit": return detail.unifiedDiff ? [detail.unifiedDiff] : [
      detail.oldString?.replace(/^/gm, "- "),
      detail.newString?.replace(/^/gm, "+ "),
    ]
    case "search": return [
      detail.content ?? detail.filePaths?.join("\n"),
      detail.webResults?.map(result => `${result.title} · ${result.url}`).join("\n"),
      detail.truncated && "Results truncated by Paseo",
    ]
    case "fetch": return [detail.code, detail.result]
    case "sub_agent": return [detail.subAgentType, detail.childSessionId, detail.log]
    case "worktree_setup": return [detail.worktreePath, detail.log]
    case "plan":
    case "plain_text": return [detail.text]
    case "unknown": return [JSON.stringify({ input: detail.input, output: detail.output }, null, 2)]
  }
}

function body(tool: Row, prompt?: string | null) {
  if (tool.type === "child") {
    const description = tool.description?.toLowerCase() === tool.name.toLowerCase() ? "" : tool.description
    let text
    if (prompt === undefined) text = color.dim("Loading prompt…")
    else if (prompt) text = color.dim("Prompt") + "\n" + stripTerminalSequences(prompt)
    else if (description) text = color.dim("Description") + "\n" + stripTerminalSequences(description)
    else if (prompt === null) text = color.dim("Could not load prompt. Reopen to retry.")
    else text = color.dim("Paseo did not include the prompt")
    return new Text(text + "\n" + color.dim(stripTerminalSequences(tool.callId)), 6, 0)
  }
  const parts = output(tool.detail)
  if (tool.status === "failed") {
    parts.push(typeof tool.error === "string" ? tool.error : JSON.stringify(tool.error, null, 2))
  }
  const text = stripTerminalSequences(parts.filter(Boolean).join("\n")).trimEnd()
  return new Text(text || color.dim(tool.status === "running" ? "Waiting for output…" : "No output"), 6, 0)
}

const arrow = color.white("› ")
const previewLines = 10

export function isToolHeader(line: string) {
  return line.trimStart().startsWith(arrow)
}

class ToolRow {
  tool!: Row
  name = ""
  private header = new Text("", 4, 0)
  private content?: Text
  private expanded = false
  private full = false
  private prompt?: string | null
  private loading = false
  private requestRender: () => void

  constructor(requestRender: () => void) {
    this.requestRender = requestRender
  }

  private async loadPrompt() {
    if (this.tool.type !== "child" || this.loading || this.prompt) return
    this.loading = true
    try {
      this.prompt = await initialPrompt(this.tool) ?? ""
    } catch {
      this.prompt = null
    }
    this.loading = false
    this.content = undefined
    this.requestRender()
  }

  update(tool: Row) {
    this.tool = tool
    this.content = undefined
    const [name, label] = tool.type === "child" ? ["agent", agentLabel(tool)] : describe(tool)
    this.name = name
    const style = tool.status === "failed" ? color.red : color.dim
    const elapsed = tool.type === "child" && tool.status !== "running" ? " · " + duration(tool) : ""
    this.header.setText(`${stripTerminalSequences(label)} ${style("· " + tool.status + elapsed)}`)
    if (this.expanded && tool.status !== "running") void this.loadPrompt()
  }

  render(width: number) {
    const [first, ...rest] = this.header.render(width)
    const lines = ["  " + arrow + first.slice(4), ...rest]
    if (!this.expanded) return lines

    this.content ??= body(this.tool, this.prompt)
    const output = this.content.render(width)
    if (output.length <= previewLines) return lines.concat(output)

    const action = this.full ? "Show less" : `Show ${output.length - previewLines} more lines`
    return lines.concat(this.full ? output : output.slice(0, previewLines),
      truncateToWidth("    " + arrow + color.dim(action), width))
  }

  handleMouse({ y, width, height }: TuiMouseEvent) {
    if (y < this.header.render(width).length) {
      this.expanded = !this.expanded
      this.full = false
      if (this.expanded) void this.loadPrompt()
    } else if (y === height - 1 && this.content && this.content.render(width).length > previewLines) {
      this.full = !this.full
    } else {
      return
    }
    return { handled: true }
  }

  invalidate() {
    this.header.invalidate()
    this.content?.invalidate()
  }
}

export class ToolGroup {
  private calls = new Map<string, ToolRow>()
  private expanded = false
  private details = new Container()
  private summary = ""
  private requestRender: () => void

  constructor(requestRender: () => void) {
    this.requestRender = requestRender
  }

  update(tool: Row) {
    let row = this.calls.get(tool.callId)
    if (!row) {
      row = new ToolRow(this.requestRender)
      this.calls.set(tool.callId, row)
      this.details.addChild(row)
    }
    row.update(tool)
    const counts = new Map<string, number>()
    let failures = 0
    for (const call of this.calls.values()) {
      counts.set(call.name, (counts.get(call.name) ?? 0) + 1)
      if (call.tool.status === "failed") failures++
    }
    this.summary = [...counts].map(([name, n]) => {
      const suffix = n === 1 ? "" : name.endsWith("ch") ? "es" : "s"
      return `${n} ${name}${suffix}`
    }).join(", ")
    if (failures) this.summary += color.red(` · ${failures} failed`)
  }

  toggle() {
    this.expanded = !this.expanded
  }

  handleMouse(event: TuiMouseEvent) {
    if (event.y === 1) {
      this.toggle()
      return { handled: true }
    }
    if (this.expanded) {
      return this.details.handleMouse({ ...event, y: event.y - 2, height: event.height - 2 })
    }
  }

  invalidate() {
    this.details.invalidate()
  }

  render(width: number) {
    const header = truncateToWidth(arrow + color.dim(this.summary), width)
    return ["", header, ...(this.expanded ? this.details.render(width) : [])]
  }
}
