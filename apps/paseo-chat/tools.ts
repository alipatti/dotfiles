import { Text, truncateToWidth, type TuiMouseEvent } from "@earendil-works/pi-tui"
import type { PaseoAgentTimelineEvent } from "@getpaseo/client"
import { color } from "./style.ts"

type Timeline = Extract<PaseoAgentTimelineEvent["event"], { type: "timeline" }>
export type Tool = Extract<Timeline["item"], { type: "tool_call" }>

function describe({ name, detail }: Tool): [string, string] {
  switch (detail.type) {
    case "shell": return ["command", detail.command]
    case "read": return ["file read", `${name} ${detail.filePath}`]
    case "edit": return ["edit", `${name} ${detail.filePath}`]
    case "write": return ["write", `${name} ${detail.filePath}`]
    case "search": return ["search", `${name} ${detail.query}`]
    case "fetch": return ["fetch", detail.url]
    case "sub_agent": return ["agent", detail.description ?? name]
    case "plain_text": return [name, detail.label ?? name]
    default: return [name, name]
  }
}

const arrow = color.white("› ")

export function isToolHeader(line: string) {
  return line.startsWith(arrow)
}

export class ToolGroup {
  private calls = new Map<string, { name: string, status: Tool["status"], label: string }>()
  private expanded = false
  private details = new Text("", 2, 0)
  private summary = ""

  update(tool: Tool) {
    const [name, label] = describe(tool)
    this.calls.set(tool.callId, { name, status: tool.status, label })
    const counts = new Map<string, number>()
    const rows = []
    let failures = 0
    for (const call of this.calls.values()) {
      counts.set(call.name, (counts.get(call.name) ?? 0) + 1)
      if (call.status === "failed") failures++
      const style = call.status === "failed" ? color.red : color.dim
      rows.push(`${call.label} ${style("· " + call.status)}`)
    }
    this.summary = [...counts].map(([name, n]) => {
      const suffix = n === 1 ? "" : name.endsWith("ch") ? "es" : "s"
      return `${n} ${name}${suffix}`
    }).join(", ")
    if (failures) this.summary += color.red(` · ${failures} failed`)
    this.details.setText(rows.join("\n"))
  }

  toggle() {
    this.expanded = !this.expanded
  }

  handleMouse(event: TuiMouseEvent) {
    if (event.y !== 1) return
    this.toggle()
    return { handled: true }
  }

  invalidate() {
    this.details.invalidate()
  }

  render(width: number) {
    const header = truncateToWidth(arrow + color.dim(this.summary), width)
    return ["", header, ...(this.expanded ? this.details.render(width) : [])]
  }
}
