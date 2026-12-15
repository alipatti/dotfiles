import { Container, stripTerminalSequences, Text, truncateToWidth, type TuiMouseEvent } from "@earendil-works/pi-tui"
import type { PaseoAgentTimelineEvent } from "@getpaseo/client"
import { color, markdown, providerIcons } from "./style.ts"
import { watchChild, type ChildSnapshot, type Subagent } from "./subagents.ts"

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

function childBody(child: Subagent, snapshot?: ChildSnapshot) {
  const block = new Container()
  const note = (text: string) => block.addChild(new Text(color.dim(stripTerminalSequences(text)), 6, 0))
  const description = child.description?.toLowerCase() === child.name.toLowerCase() ? "" : child.description
  if (snapshot?.prompt || description) {
    note(snapshot?.prompt ? "Prompt" : "Description")
    block.addChild(new Text(stripTerminalSequences(snapshot?.prompt || description || ""), 6, 0))
  } else if (snapshot && !snapshot.error) {
    note("Paseo did not include the prompt")
  }
  note(child.callId)
  if (snapshot?.output) {
    note("Output")
    block.addChild(markdown(stripTerminalSequences(snapshot.output), 6))
  }
  if (snapshot?.error) note(snapshot.error)
  else if (!snapshot) note("Loading…")
  else if (child.status === "running" && snapshot.activity) note(snapshot.activity)
  else if (!snapshot.output) note(child.status === "running" ? "Waiting for output…" : "No output")
  return block
}

function body(tool: Row, snapshot?: ChildSnapshot) {
  if (tool.type === "child") return childBody(tool, snapshot)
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

export class ToolRow {
  tool!: Row
  name = ""
  private header = new Text("", 4, 0)
  private content?: Text | Container
  private expanded = false
  private full = false
  private snapshot?: ChildSnapshot
  private unwatch?: () => void
  private visible = true
  private final = false
  private requestRender: () => void

  constructor(requestRender: () => void) {
    this.requestRender = requestRender
  }

  private syncWatch() {
    this.unwatch?.()
    this.unwatch = undefined
    if (!this.visible || !this.expanded || this.tool.type !== "child" || this.final) return
    const child = this.tool
    this.unwatch = watchChild(child, snapshot => {
      this.snapshot = snapshot
      this.final = child.status !== "running" && !snapshot.error
      this.content = undefined
      this.requestRender()
    })
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return
    this.visible = visible
    this.syncWatch()
  }

  update(tool: Row) {
    const statusChanged = this.tool?.status !== tool.status
    this.tool = tool
    this.content = undefined
    const [name, label] = tool.type === "child" ? ["agent", agentLabel(tool)] : describe(tool)
    this.name = name
    const style = tool.status === "failed" ? color.red : color.dim
    const elapsed = tool.type === "child" && tool.status !== "running" ? " · " + duration(tool) : ""
    this.header.setText(`${stripTerminalSequences(label)} ${style("· " + tool.status + elapsed)}`)
    if (tool.type === "child" && statusChanged) {
      this.final = false
      this.syncWatch()
    }
  }

  render(width: number) {
    const [first, ...rest] = this.header.render(width)
    const lines = ["  " + arrow + first.slice(4), ...rest]
    if (!this.expanded) return lines

    this.content ??= body(this.tool, this.snapshot)
    const output = this.content.render(width)
    if (output.length <= previewLines) return lines.concat(output)

    const child = this.tool.type === "child"
    const action = this.full ? "Show less" : `Show ${output.length - previewLines} ${child ? "earlier" : "more"} lines`
    const preview = child ? output.slice(-previewLines) : output.slice(0, previewLines)
    return lines.concat(this.full ? output : preview,
      truncateToWidth("    " + arrow + color.dim(action), width))
  }

  handleMouse({ y, width, height }: TuiMouseEvent) {
    if (y < this.header.render(width).length) {
      this.expanded = !this.expanded
      this.full = false
      this.syncWatch()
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
    for (const row of this.calls.values()) row.setVisible(this.expanded)
  }

  dispose() {
    for (const row of this.calls.values()) row.setVisible(false)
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
