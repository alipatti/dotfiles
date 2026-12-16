import { Container, getKeybindings, matchesKey, type SelectList, Text, truncateToWidth } from "@earendil-works/pi-tui"
import type { PaseoAgent } from "@getpaseo/client"
import { isDelegatedAgent } from "@getpaseo/protocol/agent-labels"
import { editorKeys, keys } from "./config.ts"
import { api } from "./daemon.ts"
import { clean, color } from "./style.ts"
import { createPicker, createPrompt, ui } from "./ui.ts"

const timestamp = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short" })
const listKeys = ["tui.select.confirm", "tui.select.up", "tui.select.down", "tui.select.pageUp", "tui.select.pageDown"] as const

function singleLine(text: string) {
  return clean(text).replace(/\s+/g, " ").trim()
}

export class ChatPicker extends Container {
  private search = createPrompt(color.whiteBright("/ "))
  private chats: { agent: PaseoAgent, label: string, detail: string, keywords: string }[] = []
  private list?: SelectList
  private height = 0
  private result = Promise.withResolvers<PaseoAgent | undefined>()
  private controller = new AbortController()
  readonly signal = this.controller.signal

  override render(width: number) {
    const lines = [...super.render(width)]
    if (!this.chats.length) return lines
    this.height = Math.max(this.height, lines.length)
    while (lines.length < this.height) lines.push("")
    return lines
  }

  private filter() {
    const words = this.search.getExpandedText().trim().toLowerCase().split(/\s+/)
    const items = this.chats.flatMap(({ label, keywords }, index) =>
      words.every(word => keywords.includes(word)) ? [{ value: String(index), label }] : []
    )
    this.clear()
    this.addChild(this.search)
    this.list = undefined
    if (!items.length) {
      this.addChild(new Text(color.dim("No matching chats"), 2, 0))
      return
    }
    // reserve three rows for the prompt and one for the page counter.
    const visible = Math.max(1, Math.min(6, Math.floor((ui.terminal.rows - 4) / 2)))
    const list = createPicker(items, visible)
    list.onSelect = item => this.result.resolve(this.chats[Number(item.value)].agent)
    const render = list.render.bind(list)
    list.render = width => {
      const { startIndex, endIndex } = list["getVisibleRange"]()
      return render(width).flatMap((line, row) => {
        const index = startIndex + row
        if (index >= endIndex) return [line]
        const chat = this.chats[Number(items[index].value)]
        return [line, color.dim(truncateToWidth("    " + chat.detail, width))]
      })
    }
    const mouse = list.handleMouse.bind(list)
    list.handleMouse = event => mouse({ ...event, y: Math.floor(event.y / 2) })
    this.list = list
    this.addChild(list)
  }

  handleKey(data: string) {
    const kb = getKeybindings()
    if (matchesKey(data, keys.interrupt) || matchesKey(data, "escape")) {
      this.controller.abort()
      this.result.resolve(undefined)
    } else if (matchesKey(data, editorKeys["tui.input.submit"])) {
      this.list?.handleInput("\r")
    } else if (listKeys.some(key => kb.matches(data, key))) {
      this.list?.handleInput(data)
    } else if (this.search.focused) {
      this.search.handleInput(data)
    }
    ui.requestRender()
  }

  async pick(latest: boolean, current?: string) {
    const loading = new Text(color.dim("Loading chats…"), 2, 0)
    this.search.focused = !latest
    if (!latest) this.addChild(this.search)
    this.addChild(loading)
    const chats = []
    let cursor: string | undefined
    do {
      const { entries, pageInfo } = await api.agents.list({
        filter: { cwd: process.cwd(), includeArchived: false },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: latest ? 20 : 200, cursor },
      })
      if (this.signal.aborted) return
      for (const { agent, project } of entries) {
        if (agent.id === current || isDelegatedAgent(agent) || !agent.lastUserMessageAt) continue
        if (latest) return agent
        const date = timestamp.format(new Date(agent.updatedAt))
        const title = singleLine(agent.title || "")
        const name = singleLine(project.workspaceName || "") || title || "Untitled chat"
        const label = color.dim(date) + "  " + name
        const detail = singleLine([agent.model, title !== name && title].filter(Boolean).join(" · "))
        const keywords = [date, name, agent.provider, detail].join(" ").toLowerCase()
        chats.push({ agent, label, detail, keywords })
      }
      cursor = pageInfo.nextCursor ?? undefined
    } while (cursor)
    if (!chats.length) throw new Error(current ? "No other chats in this folder" : "No chats in this folder")

    this.chats = chats
    this.search.onChange = () => this.filter()
    this.filter()
    ui.requestRender()
    const chat = await this.result.promise
    this.list = undefined
    this.search.focused = false
    this.clear()
    this.chats = []
    this.addChild(new Text(color.dim("Loading chat…"), 2, 0))
    ui.requestRender()
    return chat
  }
}
