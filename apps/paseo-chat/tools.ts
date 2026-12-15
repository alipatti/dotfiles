import { Container, Text, truncateToWidth, type TuiMouseEvent } from "@earendil-works/pi-tui"
import type { PaseoAgentTimelineEvent } from "@getpaseo/client"
import { clean, color, providerIcons } from "./style.ts"
import type { Subagent } from "./subagents.ts"

type Timeline = Extract<PaseoAgentTimelineEvent["event"], { type: "timeline" }>
export type Tool = Extract<Timeline["item"], { type: "tool_call" }>
type Row = Tool | Subagent

export function agentLabel(child: Subagent) {
  const icon = providerIcons.get(child.provider)
  const name = icon ? `${icon} ${child.name}` : child.name
  return clean([name, !icon && child.provider, child.model].filter(Boolean).join(" · ")).replace(/\s+/g, " ")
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

function body(tool: Tool) {
  const parts = output(tool.detail)
  if (tool.status === "failed") {
    parts.push(typeof tool.error === "string" ? tool.error : JSON.stringify(tool.error, null, 2))
  }
  const text = clean(parts.filter(Boolean).join("\n")).trimEnd()
  return new Text(text || color.dim(tool.status === "running" ? "Waiting for output…" : "No output"), 6, 0)
}

const arrow = color.white("› ")
const previewLines = 10
export type Detail = "summary" | "calls" | "output"

class ToolRow {
  private tool: Row
  private header = new Text("", 2, 0)
  private content?: Text
  output: "hidden" | "preview" | "full"

  constructor(tool: Row, output: ToolRow["output"]) {
    this.tool = tool
    this.output = output
    this.update(tool)
  }

  get name() {
    return this.tool.type === "child" ? "agent" : describe(this.tool)[0]
  }

  get failed() {
    return this.tool.status === "failed"
  }

  update(tool: Row) {
    this.tool = tool
    this.content = undefined
    const label = tool.type === "child" ? agentLabel(tool) : describe(tool)[1]
    const style = this.failed ? color.red : color.dim
    const elapsed = tool.type === "child" && tool.status !== "running" ? " · " + duration(tool) : ""
    const prefix = tool.type === "child" ? "  " : arrow
    this.header.setText(prefix + clean(label) + style(" · " + tool.status + elapsed))
  }

  handleMouse({ y, width, height }: TuiMouseEvent) {
    if (this.tool.type === "child") return
    if (y < this.header.render(width).length) {
      this.output = this.output === "hidden" ? "preview" : "hidden"
    } else if (y === height - 1 && this.content && this.content.render(width).length > previewLines) {
      this.output = this.output === "preview" ? "full" : "preview"
    } else return
    return { handled: true }
  }

  invalidate() {
    this.header.invalidate()
    this.content?.invalidate()
  }

  render(width: number) {
    const lines = this.header.render(width)
    if (this.tool.type === "child" || this.output === "hidden") return lines
    this.content ??= body(this.tool)
    const output = this.content.render(width)
    if (output.length <= previewLines) return lines.concat(output)
    const full = this.output === "full"
    const action = full ? "Show less" : `Show ${output.length - previewLines} more lines`
    return lines.concat(full ? output : output.slice(0, previewLines),
      truncateToWidth("    " + arrow + color.dim(action), width))
  }
}

export class ToolGroup {
  private calls = new Map<string, ToolRow>()
  private details = new Container()
  private summary = ""
  private expanded = false
  private output: ToolRow["output"] = "hidden"

  constructor(detail: Detail) {
    this.setDetail(detail)
  }

  setDetail(detail: Detail) {
    this.expanded = detail !== "summary"
    this.output = detail === "output" ? "full" : "hidden"
    for (const row of this.calls.values()) row.output = this.output
  }

  update(tool: Row) {
    const row = this.calls.get(tool.callId)
    if (row) row.update(tool)
    else {
      const added = new ToolRow(tool, this.output)
      this.calls.set(tool.callId, added)
      this.details.addChild(added)
    }
    const counts = new Map<string, number>()
    let failures = 0
    for (const call of this.calls.values()) {
      counts.set(call.name, (counts.get(call.name) ?? 0) + 1)
      if (call.failed) failures++
    }
    this.summary = [...counts].map(([name, n]) => {
      const suffix = n === 1 ? "" : name.endsWith("ch") ? "es" : "s"
      return `${n} ${clean(name)}${suffix}`
    }).join(", ")
    if (failures) this.summary += color.red(` · ${failures} failed`)
  }

  handleMouse(event: TuiMouseEvent) {
    if (event.y === 1) {
      this.expanded = !this.expanded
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
