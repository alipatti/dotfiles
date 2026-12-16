import { Container, matchesKey, type SelectList, Text, truncateToWidth } from "@earendil-works/pi-tui"
import type { PaseoAgent, PaseoAgentListResult } from "@getpaseo/client"
import { isDelegatedAgent } from "@getpaseo/protocol/agent-labels"
import { editorKeys, keys } from "./config.ts"
import { api } from "./daemon.ts"
import { clean, color } from "./style.ts"
import { createPicker, ui } from "./ui.ts"

const timestamp = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short" })

export class ChatPicker extends Container {
  private list?: SelectList
  private detail = ""
  private result = Promise.withResolvers<PaseoAgent | undefined>()
  private controller = new AbortController()
  readonly signal = this.controller.signal

  override render(width: number) {
    const lines = [...super.render(width)]
    if (this.detail) lines.push(color.dim(truncateToWidth(this.detail, width)))
    return lines
  }

  handleKey(data: string) {
    if (matchesKey(data, keys.interrupt) || matchesKey(data, "escape")) {
      this.controller.abort()
      this.result.resolve(undefined)
    } else {
      this.list?.handleInput(matchesKey(data, editorKeys["tui.input.submit"]) ? "\r" : data)
    }
  }

  async pick(latest: boolean, current?: string) {
    const title = new Text("\n" + color.dim("Loading chats…"), 2, 0)
    this.addChild(title)
    const chats: PaseoAgentListResult["entries"] = []
    let cursor: string | undefined
    do {
      const { entries, pageInfo } = await api.agents.list({
        filter: { cwd: process.cwd(), includeArchived: false },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: latest ? 20 : 200, cursor },
      })
      if (this.signal.aborted) return
      for (const entry of entries) {
        const { agent } = entry
        if (agent.id === current || isDelegatedAgent(agent) || !agent.lastUserMessageAt) continue
        if (latest) return agent
        chats.push(entry)
      }
      cursor = pageInfo.nextCursor ?? undefined
    } while (cursor)
    if (!chats.length) throw new Error(current ? "No other chats in this folder" : "No chats in this folder")

    title.setText("\n" + color.yellow("Resume a chat"))
    const list = createPicker(chats.map(({ agent, project }, index) => ({
      value: String(index),
      label: color.dim(timestamp.format(new Date(agent.updatedAt))) + "  " +
        clean(project.workspaceName || "Untitled chat").replace(/\s+/g, " "),
    })), 6)
    this.list = list
    const describe = (chat: PaseoAgent) => {
      this.detail = "  " + clean([chat.provider, chat.model].filter(Boolean).join(" · ")).replace(/\s+/g, " ")
      ui.requestRender()
    }
    list.onSelectionChange = item => describe(chats[Number(item.value)].agent)
    list.onSelect = item => this.result.resolve(chats[Number(item.value)].agent)
    this.addChild(list)
    describe(chats[0].agent)
    const chat = await this.result.promise
    this.list = undefined
    title.setText("\n" + color.dim("Loading chat…"))
    ui.requestRender()
    return chat
  }
}
