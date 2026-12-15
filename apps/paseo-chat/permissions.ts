import { isDeepStrictEqual } from "node:util"
import {
  isKeyRepeat, matchesKey, stripTerminalSequences, Text, visibleWidth, wrapTextWithAnsi, type TuiMouseEvent,
} from "@earendil-works/pi-tui"
import type { AgentPermissionAction, AgentPermissionRequest } from "@getpaseo/protocol/agent-types"
import { keys } from "./config.ts"
import { color } from "./style.ts"

function details(request: AgentPermissionRequest) {
  const { input, detail, mcp, metadata } = request
  const plan = metadata?.planText ?? input?.plan
  if (request.kind === "plan" && typeof plan === "string") return plan
  // codex sends a form envelope instead of tool arguments for mcp approvals.
  if (mcp && isDeepStrictEqual(input, { mode: "form", requestedSchema: { type: "object" }, url: null })) return ""
  if (detail?.type === "edit" && detail.unifiedDiff) return [detail.filePath, detail.unifiedDiff].join("\n")
  if (input && Object.keys(input).length) return JSON.stringify(input, null, 2)
  return JSON.stringify(detail ?? metadata?.toolArgs, null, 2)
}

function choices(request: AgentPermissionRequest) {
  if (request.kind === "question") return []
  const actions: AgentPermissionAction[] = request.actions?.length ? request.actions : [
    { id: "accept", behavior: "allow", label: request.kind === "plan" ? "Implement" : "Allow" },
    { id: "reject", behavior: "deny", label: "Deny" },
  ]
  // never choose a broader permission just because it appears first.
  const allow = actions.filter(action => action.behavior === "allow")
  const approve = allow.length === 1 ? allow[0] :
    allow.find(action => action.intent === "implement" || ["once", "allow_once"].includes(action.id))
  const deny = actions.find(action => action.behavior === "deny")
  return actions.map(action => {
    const key = action === approve ? keys.approve : action === deny ? keys.deny : undefined
    const style = action.behavior === "allow" ? color.green : color.red
    const label = style(stripTerminalSequences(action.label)) + (key ? color.dim(` [${key}]`) : "")
    return { action, key, label }
  })
}

export class Permission {
  private header: Text
  private choices: ReturnType<typeof choices>
  private buttons: { x: number, y: number, end: number, action: AgentPermissionAction }[] = []
  private submit: (action: AgentPermissionAction) => Promise<void>
  private redraw: () => void
  private sending = false
  private error = ""

  constructor(request: AgentPermissionRequest, submit: Permission["submit"], redraw: () => void) {
    this.submit = submit
    this.redraw = redraw
    this.choices = choices(request)
    const title = request.mcp ? `${request.mcp.server}.${request.mcp.tool}` : request.title ?? request.name
    const question = request.kind === "question"
    const description = [request.description, !question && details(request)].filter(Boolean).join("\n")
    this.header = new Text([
      color.yellow(stripTerminalSequences(title)),
      stripTerminalSequences(description),
      question && color.dim("Open Paseo to answer this question"),
    ].filter(Boolean).join("\n"), 2, 0)
  }

  private async respond(action: AgentPermissionAction) {
    if (this.sending) return
    this.sending = true
    this.error = ""
    this.redraw()
    try {
      await this.submit(action)
    } catch (error) {
      this.sending = false
      this.error = stripTerminalSequences(String(error))
      this.redraw()
    }
  }

  handleKey(data: string) {
    const choice = this.choices.find(({ key }) => key && matchesKey(data, key))
    if (!choice) return false
    if (!isKeyRepeat(data)) void this.respond(choice.action)
    return true
  }

  handleMouse({ x, y }: TuiMouseEvent) {
    const hit = this.buttons.find(button => button.y === y && x >= button.x && x < button.end)
    if (!hit) return
    void this.respond(hit.action)
    return { handled: true }
  }

  invalidate() {
    this.header.invalidate()
  }

  render(width: number) {
    const lines = ["", ...this.header.render(width)]
    this.buttons = []
    if (this.sending) return [...lines, ...new Text(color.dim("Sending decision…"), 2, 0).render(width)]
    if (this.error) lines.push(...new Text(color.red(this.error), 2, 0).render(width))
    const padding = " ".repeat(Math.min(2, width - 1))
    const inline = visibleWidth(padding + this.choices.map(choice => choice.label).join("   ")) <= width
    let row = ""
    for (const { action, label } of this.choices) {
      for (const part of wrapTextWithAnsi(label, width - padding.length)) {
        if (row && !inline) {
          lines.push(row)
          row = ""
        }
        row += row ? "   " : padding
        const x = visibleWidth(row)
        row += part
        this.buttons.push({ action, x, y: lines.length, end: visibleWidth(row) })
      }
    }
    if (row) lines.push(row)
    return lines
  }
}
