import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { stripTerminalSequences, Text, type TUI, visibleWidth } from "@earendil-works/pi-tui"
import type { PaseoAgent } from "@getpaseo/client"
import { UsageReportChangedStatusPayloadSchema, type UsageReportEntry } from "@getpaseo/protocol/messages"
import { initialModel, type Model } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { color, providerIcons } from "./style.ts"

const run = promisify(execFile)
const modules = ["directory", "rust", "python", "git_branch", "git_commit", "git_state", "git_status", "git_metrics"]

async function starship() {
  const cwd = process.cwd()
  const [directory, ...right] = await Promise.all(modules.map(async name => {
    const { stdout } = await run("starship", ["module", name, "--path", cwd, "--logical-path", cwd])
    // match config/agents/statusline.py and restore gray after red and green.
    const text = stdout
      .replace(/\x1b\[(?!(?:0|3[12]|9[12])m)[0-9;]*m/g, "")
      .replace(/^((?:\x1b\[[0-9;]*m)*)\s+/, "$1")
      .replace(/\s+((?:\x1b\[[0-9;]*m)*)$/, "$1")
      .replaceAll("\x1b[0m", "\x1b[39m")
    return stripTerminalSequences(text).trim() ? text : ""
  }))
  return [directory, right.filter(Boolean).join(" ")].filter(Boolean).join(" | ")
}

function percent(value: number) {
  const rounded = Math.round(value)
  const shown = rounded + "%"
  if (rounded >= 90) return color.red(shown)
  if (rounded >= 75) return color.yellow(shown)
  return shown
}

function tokens(count: number) {
  return count < 1000 ? String(count) : Math.round(count / 1000) + "k"
}

function reset(at: string) {
  const minutes = Math.floor((Date.parse(at) - Date.now()) / 60000)
  if (minutes < 0) return "now"
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

function usage(entry: UsageReportEntry) {
  if (entry.report.status !== "available" || entry.defaultEnabled === false) return []
  const source = providerIcons.get(entry.sourceId) ?? entry.sourceLabel
  const windows = entry.report.windows
  const summary = windows.filter(w => w.summary)
  return (summary.length ? summary : windows).flatMap(w => {
    const used = w.usedPct ?? (w.remainingPct == null ? null : 100 - w.remainingPct)
    if (used == null) return []
    const label = w.shortLabel ?? w.label
    const name = label && label !== "5h" && label !== "wk" ? `${source} ${label}` : source
    const remaining = w.resetsAt ? ` (${reset(w.resetsAt)})` : ""
    return [`${name} ${percent(used)}${remaining}`]
  })
}

export class Status extends Text {
  private ui: TUI
  private prompt = ""
  private selection = initialModel
  private context = ""
  private reports = new Map<string, UsageReportEntry>()
  private timer?: NodeJS.Timeout

  constructor(ui: TUI) {
    super("", 2, 0)
    this.ui = ui
  }

  override render(width: number) {
    const limits = [...this.reports.values()].flatMap(usage).join(" | ")
    const { model, thinkingOptionId } = this.selection
    const agent = [`󰚩 ${model}`, thinkingOptionId, this.context].filter(Boolean).join(" ")
    const combined = [agent, limits].filter(Boolean).join(" | ")
    const info = visibleWidth(combined) <= width - 4 ? [combined] : [agent, limits]
    this.setText([this.prompt, ...info].filter(Boolean).map(line => color.gray(line)).join("\n"))
    return super.render(width)
  }

  async refreshPrompt() {
    this.prompt = await starship().catch(() => process.cwd())
    this.ui.requestRender()
  }

  updateContext(usage?: PaseoAgent["lastUsage"]) {
    const used = usage?.contextWindowUsedTokens
    const max = usage?.contextWindowMaxTokens
    if (used != null && max) {
      this.context = `${percent(100 * used / max)} (${tokens(max)})`
    }
    this.ui.requestRender()
  }

  select(selection: Model, fresh = false) {
    if (fresh || this.selection.provider !== selection.provider) this.context = ""
    this.selection = selection
    this.ui.requestRender()
  }

  watch(id: string) {
    const update = (agent: PaseoAgent) => {
      if (agent.id !== id || (agent.provider && agent.provider !== this.selection.provider)) return
      const model = agent.runtimeInfo?.model ?? agent.model
      if (model) this.selection = { ...this.selection, model }
      this.updateContext(agent.lastUsage)
    }
    const observation = daemon.observeAgents({ filter: { query: id } })
    observation.subscribe({
      snapshot({ entries }) {
        for (const { agent } of entries) update(agent)
      },
      update(message) {
        if (message.type === "agent_update" && message.payload.kind === "upsert") update(message.payload.agent)
      },
    })
    return () => void observation.release()
  }

  private put(entry: UsageReportEntry) {
    const current = this.reports.get(entry.id)
    if (current && current.fetchedAt > entry.fetchedAt) return
    this.reports.set(entry.id, entry)
    this.ui.requestRender()
  }

  start() {
    void this.refreshPrompt()
    api.observeEvents(["status.usage_report_changed"]).subscribe({
      snapshot() {},
      update: message => {
        if (message.type !== "status") return
        const result = UsageReportChangedStatusPayloadSchema.safeParse(message.payload)
        if (result.success) this.put(result.data.report)
      },
    })
    const refresh = async () => {
      try {
        const { reports } = await daemon.listUsageReports({}, entry => this.put(entry))
        for (const id of this.reports.keys()) {
          if (!reports.some(report => report.id === id)) this.reports.delete(id)
        }
      } catch {
        this.reports.clear()
      }
      this.ui.requestRender()
    }
    void refresh()
    let minutes = 0
    this.timer = setInterval(() => {
      this.ui.requestRender()
      if (++minutes % 5 === 0) void refresh()
    }, 60_000)
  }

  stop() {
    clearInterval(this.timer)
  }
}
