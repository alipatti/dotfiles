import type { PaseoAgent, PaseoAgentHandle, PaseoAgentQueueItem, PaseoAgentQueueState, PaseoAgentTimelineEvent, PaseoWorkspaceHandle } from "@getpaseo/client"
import type { Model } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { watchSubagents, type Subagent } from "./subagents.ts"

export type SessionHandlers = {
  receive: (event: PaseoAgentTimelineEvent) => void
  child: (agent: Subagent) => void
  warn: (message: string) => void
  watch: (id: string) => () => void
  redraw: () => void
}

export function target(model: Model) {
  return model.provider + "/" + model.model
}

export function recentHistory(agent: PaseoAgentHandle) {
  return agent.timeline.refetch({
    direction: "tail", projection: "projected", limit: 100, wholeTurns: true,
  })
}

// one session per conversation. keep each successful step if the next one fails.
export class Session {
  private workspace?: PaseoWorkspaceHandle
  private unsubscribe?: () => void
  private stopStatus?: () => void
  private created?: PaseoAgentHandle
  provider?: string
  queue?: PaseoAgentQueueState
  readonly running = new Map<string, Subagent>()

  close() {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.stopStatus?.()
    this.stopStatus = undefined
  }

  async archive() {
    const agent = this.agent
    if (!agent) return
    const workspaceId = agent.workspaceId ?? this.workspace?.id
    if (workspaceId) {
      const { entries } = await api.agents.list({
        filter: { workspaceId, includeArchived: false },
        page: { limit: 2 },
      })
      if (entries.length === 1 && entries[0].agent.id === agent.id) {
        const { error } = await api.workspaces.archive(workspaceId)
        if (error) throw new Error(error)
        return
      }
    }
    await agent.archive()
  }

  async configure(choice: Model) {
    if (!this.created || this.provider !== choice.provider) return
    const notice = await daemon.applyAgentConfig(this.created.id, {
      modelId: choice.model, thinkingOptionId: choice.thinkingOptionId ?? null,
    }, { expectedProvider: choice.provider })
    if (notice?.type === "error") throw new Error(notice.message)
    return notice?.message
  }

  async send(agent: PaseoAgentHandle, text: string, model?: Model, messageId = crypto.randomUUID(),
    attachments: Awaited<ReturnType<typeof upload>> = []) {
    if (model && model.provider !== this.provider) {
      await daemon.switchAgentProvider(agent.id, { ...model, modeId: mode(model), text, attachments, messageId })
      this.provider = model.provider
    } else {
      await agent.send(text, { messageId, ...(attachments.length ? { attachments } : {}) })
    }
  }

  async create(prompt: string, model: Model, signal?: AbortSignal) {
    this.workspace ??= await api.workspaces.create({
      source: { kind: "directory", path: process.cwd() },
      firstAgentContext: { prompt },
    })
    signal?.throwIfAborted()
    if (!this.created) {
      this.created = await this.workspace.agents.create({
        config: { provider: target(model), thinkingOptionId: model.thinkingOptionId, modeId: mode(model) },
      })
      this.provider = model.provider
    }
    return this.created
  }

  async open(prompt: string, model: Model, signal: AbortSignal, handlers: SessionHandlers) {
    const agent = await this.create(prompt, model, signal)
    await this.attach(agent, signal, handlers, false)
    this.stopStatus = handlers.watch(agent.id)
    return agent
  }

  select(chat: PaseoAgent) {
    this.created = api.agents.ref(chat)
    this.provider = chat.provider
    return this.created
  }

  async resume(chat: PaseoAgent, signal: AbortSignal, handlers: SessionHandlers) {
    const agent = this.select(chat)
    await this.attach(agent, signal, handlers, true)
    try {
      const history = await recentHistory(agent)
      signal.throwIfAborted()
      this.provider = history.agent?.provider ?? chat.provider
      this.stopStatus = handlers.watch(chat.id)
      return history
    } catch (error) {
      this.close()
      throw error
    }
  }

  private async attach(agent: PaseoAgentHandle, signal: AbortSignal, handlers: SessionHandlers, resuming: boolean) {
    signal.throwIfAborted()
    const stopChildren = await watchSubagents(agent.id, this.running, handlers.child, handlers.warn, resuming)
    let timeline: ReturnType<PaseoAgentHandle["timeline"]["subscribe"]> | undefined
    try {
      signal.throwIfAborted()
      timeline = agent.timeline.subscribe(event => {
        // initial errors also reject ready. only a later error ends the chat.
        if (event.event.type !== "error" || this.unsubscribe) handlers.receive(event)
      })
      await timeline.ready
      signal.throwIfAborted()
      const stopQueue = agent.queue.subscribe(queue => {
        this.queue = queue
        handlers.redraw()
      }, { onError: error => handlers.warn(String(error)) })
      this.unsubscribe = () => {
        stopQueue()
        timeline?.()
        stopChildren()
      }
    } catch (error) {
      timeline?.()
      stopChildren()
      throw error
    }
  }

  get agent() {
    return this.unsubscribe ? this.created : undefined
  }
}

// each provider's closest mode to "a reviewer approves, the user isn't asked",
// same as the subagent presets. the daemon doesn't apply a default itself:
// an unset mode gives claude "default" (ask for everything) and agy full access.
const modes: Record<string, string> = {
  antigravity: "accept-edits",
  claude: "auto",
  codex: "auto-review",
}

function mode(model: Model) {
  return modes[model.provider]
}

export type DraftAttachment = { bytes: Uint8Array, mimeType: string } | NonNullable<PaseoAgentQueueItem["attachments"]>[number]

export async function upload(draft: DraftAttachment[], signal: AbortSignal) {
  const attachments = []
  for (const image of draft) {
    signal.throwIfAborted()
    if ("type" in image) {
      attachments.push(image)
      continue
    }
    const { file, error } = await daemon.uploadFile({ fileName: "image." + image.mimeType.slice(6), ...image })
    if (!file || error) throw new Error(error || "Image upload failed")
    attachments.push({ ...file, role: "image" as const })
  }
  return attachments
}
