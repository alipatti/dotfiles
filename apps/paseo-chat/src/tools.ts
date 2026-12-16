import { Text, truncateToWidth } from "@earendil-works/pi-tui"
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
export type Detail = "summary" | "calls" | "output"

type Call = { tool: Row, name: string, header: Text, content?: Text }

export class ToolGroup {
  private calls = new Map<string, Call>()
  private summary = ""
  private detail: () => Detail

  constructor(detail: () => Detail) {
    this.detail = detail
  }

  update(tool: Row) {
    const [name, label] = tool.type === "child" ? ["agent", agentLabel(tool)] : describe(tool)
    const style = tool.status === "failed" ? color.red : color.dim
    const elapsed = tool.type === "child" && tool.status !== "running" ? " · " + duration(tool) : ""
    const prefix = tool.type === "child" ? "  " : arrow
    const header = new Text(prefix + clean(label) + style(" · " + tool.status + elapsed), 2, 0)
    this.calls.set(tool.callId, { tool, name, header })

    const counts = new Map<string, number>()
    let failures = 0
    for (const call of this.calls.values()) {
      counts.set(call.name, (counts.get(call.name) ?? 0) + 1)
      if (call.tool.status === "failed") failures++
    }
    this.summary = [...counts].map(([name, n]) => {
      const suffix = n === 1 ? "" : name.endsWith("ch") ? "es" : "s"
      return `${n} ${clean(name)}${suffix}`
    }).join(", ")
    if (failures) this.summary += color.red(` · ${failures} failed`)
  }

  invalidate() {
    for (const call of this.calls.values()) {
      call.header.invalidate()
      call.content?.invalidate()
    }
  }

  render(width: number) {
    const detail = this.detail()
    const lines = ["", truncateToWidth(arrow + color.dim(this.summary), width)]
    if (detail === "summary") return lines
    for (const call of this.calls.values()) {
      for (const line of call.header.render(width)) lines.push(line)
      if (detail === "output" && call.tool.type !== "child") {
        call.content ??= body(call.tool)
        for (const line of call.content.render(width)) lines.push(line)
      }
    }
    return lines
  }
}
