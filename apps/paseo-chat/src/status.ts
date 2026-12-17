import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { stripTerminalSequences, Text, type TUI } from "@earendil-works/pi-tui"
import type { PaseoAgent } from "@getpaseo/client"
import { UsageReportChangedStatusPayloadSchema, type UsageReportEntry } from "@getpaseo/protocol/messages"
import { initialModel, type Model } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { color, providerIcons } from "./style.ts"

const run = promisify(execFile)

// render the shell's first line with minimum fill, skipping its input line.
async function starship() {
  const { stdout } = await run("starship", ["prompt", "--terminal-width", "1"], {
    // fish inserts a clear-screen sequence before the first line.
    env: { ...process.env, STARSHIP_SHELL: "" },
  })
  return formatPrompt(stdout)
}

export function formatPrompt(stdout: string) {
  // starship renders $fill as a separately styled space at minimum width.
  return stdout.trim().split("\n")[0]
    .split(/\x1b\[[\d;]+m +\x1b\[0m/, 2)
    .map(part => stripTerminalSequences(part).trim())
    .filter(Boolean)
    .join(" | ")
}

function percent(value: number) {
  return Math.round(value) + "%"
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
  private pendingPrompt?: Promise<string>
  private selection = initialModel
  private context = ""
  private reports = new Map<string, UsageReportEntry>()

  constructor(ui: TUI) {
    super("", 2, 0)
    this.ui = ui
  }

  override render(width: number) {
    const limits = [...this.reports.values()].flatMap(usage).join(" | ")
    const { model, thinkingOptionId } = this.selection
    const agent = [`󰚩 ${model}`, thinkingOptionId, this.context].filter(Boolean).join(" ")
    this.setText([this.prompt, agent, limits].filter(Boolean).map(line => color.gray(line)).join("\n"))
    return super.render(width)
  }

  async refreshPrompt() {
    const request = starship().catch(() => process.cwd())
    this.pendingPrompt = request
    const prompt = await request
    // a turn can finish while a periodic refresh is still running.
    if (this.pendingPrompt !== request) return
    this.pendingPrompt = undefined
    if (prompt === this.prompt) return
    this.prompt = prompt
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

  start(turnActive: () => boolean) {
    void this.refreshPrompt()
    const promptTimer = setInterval(() => {
      if (turnActive() && !this.pendingPrompt) void this.refreshPrompt()
    }, 3_000)
    const usage = api.observeEvents(["status.usage_report_changed"])
    usage.subscribe({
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
    const timer = setInterval(() => {
      this.ui.requestRender()
      if (++minutes % 5 === 0) void refresh()
    }, 60_000)
    return () => {
      clearInterval(promptTimer)
      this.pendingPrompt = undefined
      clearInterval(timer)
      void usage.release()
    }
  }
}
