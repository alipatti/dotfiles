import type { PaseoAgent } from "@getpaseo/client"
import { PARENT_AGENT_ID_LABEL } from "@getpaseo/protocol/agent-labels"
import { api, daemon } from "./daemon.ts"

type ProviderAgent = Awaited<ReturnType<typeof daemon.listProviderSubagents>>["subagents"][number]

export type Subagent = {
  type: "child"
  callId: string
  provider: string
  name: string
  model?: string | null
  status: ProviderAgent["status"]
  createdAt: string
  updatedAt: string
}

export function providerChild(child: ProviderAgent): Subagent {
  return {
    type: "child",
    callId: child.id,
    provider: child.provider,
    name: child.title || child.description || child.id,
    model: child.subtitle,
    status: child.status,
    createdAt: child.createdAt,
    updatedAt: child.updatedAt,
  }
}

export async function watchSubagents(
  parent: string,
  active: Map<string, Subagent>,
  report: (child: Subagent) => void,
  warn: (message: string) => void,
  resuming = false,
) {
  // a live update takes precedence over the initial list, including removals.
  let changed = resuming ? new Set<string>() : undefined
  const pending = new Map<string, Set<string>>()
  const providers = api.observeEvents(["agent.provider_subagents.update"])
  const managed = daemon.observeAgents({ filter: { labels: { [PARENT_AGENT_ID_LABEL]: parent } } })

  function change(child: Subagent) {
    if (child.status === "running") active.set(child.callId, child)
    else active.delete(child.callId)
    report(child)
  }

  function remove(id: string) {
    pending.delete(id)
    const child = active.get(id)
    if (child) change({ ...child, status: "canceled", updatedAt: new Date().toISOString() })
  }

  providers.subscribe({
    snapshot() {},
    update(message) {
      if (message.type !== "agent.provider_subagents.update") return
      const event = message.payload
      if (event.kind === "upsert" && event.subagent.parentAgentId === parent) {
        changed?.add(event.subagent.id)
        change(providerChild(event.subagent))
      } else if (event.kind === "remove" && event.parentAgentId === parent) {
        changed?.add(event.subagentId)
        remove(event.subagentId)
      }
    },
  })

  function updateManaged(agent: PaseoAgent) {
    if (agent.labels[PARENT_AGENT_ID_LABEL] !== parent) return
    // snapshots repeat outstanding requests. respond once per child and request.
    const previous = pending.get(agent.id)
    if (agent.pendingPermissions.length) {
      pending.set(agent.id, new Set(agent.pendingPermissions.map(request => request.id)))
    } else pending.delete(agent.id)
    for (const request of agent.pendingPermissions) {
      if (previous?.has(request.id)) continue
      void daemon.respondToPermissionAndWait(agent.id, request.id, {
        behavior: "deny", message: "Subagent permissions are disabled in paseo-chat",
      }).catch(error => {
        if (pending.get(agent.id)?.has(request.id)) {
          warn(`Could not deny ${request.name} for ${agent.title || agent.id}. Open Paseo to resolve it. ${error}`)
        }
      })
    }

    const running = agent.status === "running" || agent.status === "initializing"
    if (!running && !active.has(agent.id)) return
    change({
      type: "child",
      callId: agent.id,
      provider: agent.provider,
      name: agent.title || agent.id,
      model: agent.runtimeInfo?.model ?? agent.model,
      createdAt: agent.createdAt,
      updatedAt: agent.updatedAt,
      status: running ? "running" : agent.status === "error" ? "failed" : "completed",
    })
  }

  managed.subscribe({
    snapshot({ entries }) {
      for (const { agent } of entries) updateManaged(agent)
    },
    update(message) {
      if (message.type !== "agent_update") return
      const event = message.payload
      if (event.kind === "upsert") updateManaged(event.agent)
      else remove(event.agentId)
    },
    error: error => warn(`Lost subagent updates. Check Paseo for pending permissions. ${error}`),
  })
  const close = () => {
    active.clear()
    pending.clear()
    void providers.release()
    void managed.release()
  }
  try {
    await Promise.all([providers.ready, managed.ready])
    if (changed) {
      try {
        const { subagents } = await daemon.listProviderSubagents(parent)
        for (const child of subagents) {
          if (child.status === "running" && !changed.has(child.id)) change(providerChild(child))
        }
      } catch (error) {
        warn(`Could not load running subagents: ${error}`)
      }
      changed = undefined
    }
    return close
  } catch (error) {
    close()
    throw error
  }
}
