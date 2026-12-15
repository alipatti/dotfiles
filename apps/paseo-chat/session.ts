import type { PaseoAgentHandle, PaseoAgentTimelineEvent, PaseoWorkspaceHandle } from "@getpaseo/client"
import type { Model } from "./config.ts"
import { api, daemon } from "./daemon.ts"
import { watchSubagents, type Subagent } from "./subagents.ts"

type Handlers = {
  receive: (event: PaseoAgentTimelineEvent) => void
  child: (agent: Subagent) => void
  warn: (message: string) => void
  watch: (id: string) => () => void
}

export function target(model: Model) {
  return model.provider + "/" + model.model
}

// one session per conversation. keep each successful step if the next one fails.
export class Session {
  private workspace?: PaseoWorkspaceHandle
  private unsubscribe?: () => void
  private created?: PaseoAgentHandle
  provider?: string
  readonly running = new Map<string, Subagent>()

  close() {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  async configure(choice: Model) {
    if (!this.created || this.provider !== choice.provider) return
    const notice = await daemon.applyAgentConfig(this.created.id, {
      modelId: choice.model, thinkingOptionId: choice.thinkingOptionId ?? null,
    }, { expectedProvider: choice.provider })
    if (notice?.type === "error") throw new Error(notice.message)
    return notice?.message
  }

  async open(prompt: string, model: Model, signal: AbortSignal, handlers: Handlers) {
    this.workspace ??= await api.workspaces.create({
      source: { kind: "directory", path: process.cwd() },
      firstAgentContext: { prompt },
    })
    signal.throwIfAborted()
    if (!this.created) {
      this.created = await this.workspace.agents.create({
        config: { provider: target(model), thinkingOptionId: model.thinkingOptionId, modeId: mode(model) },
      })
      this.provider = model.provider
    }
    const agent = this.created
    signal.throwIfAborted()
    const stopChildren = await watchSubagents(agent.id, this.running, handlers.child, handlers.warn)
    let timeline: ReturnType<PaseoAgentHandle["timeline"]["subscribe"]> | undefined
    try {
      signal.throwIfAborted()
      timeline = agent.timeline.subscribe(event => {
        // initial errors also reject ready. only a later error ends the chat.
        if (event.event.type !== "error" || this.unsubscribe) handlers.receive(event)
      })
      await timeline.ready
      signal.throwIfAborted()
      const stopStatus = handlers.watch(agent.id)
      this.unsubscribe = () => {
        timeline?.()
        stopChildren()
        stopStatus()
      }
      return agent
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

// agy's daemon default is full access. match the subagent preset instead.
export function mode(model: Model) {
  return model.provider === "antigravity" ? "accept-edits" : undefined
}

export async function upload(images: { bytes: Uint8Array, mimeType: string }[], signal: AbortSignal) {
  const attachments = []
  for (const image of images) {
    signal.throwIfAborted()
    const { file, error } = await daemon.uploadFile({ fileName: "image." + image.mimeType.slice(6), ...image })
    if (!file || error) throw new Error(error || "Image upload failed")
    attachments.push({ ...file, role: "image" as const })
  }
  return attachments
}
