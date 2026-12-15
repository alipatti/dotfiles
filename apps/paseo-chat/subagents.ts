import { homedir } from "node:os"
import { DatabaseSync } from "node:sqlite"
import type { PaseoAgent } from "@getpaseo/client"
import { api, daemon } from "./daemon.ts"

type ProviderAgent = Awaited<ReturnType<typeof daemon.listProviderSubagents>>["subagents"][number]

export type Subagent = {
  type: "child"
  callId: string
  name: string
  model?: string | null
  description?: string | null
  status: ProviderAgent["status"]
  createdAt: string
  updatedAt: string
}

// paseo passes the codex thread id but omits the model from its child records.
function codexModel(id: string) {
  const home = process.env.CODEX_HOME ?? `${homedir()}/.codex`
  try {
    const db = new DatabaseSync(`${home}/state_5.sqlite`, { readOnly: true })
    try {
      const model = db.prepare("SELECT model FROM threads WHERE id = ?").get(id)?.model
      if (typeof model === "string") return model
    } finally {
      db.close()
    }
  } catch {
    // the local index may be missing or from another codex version.
    return undefined
  }
}

export function providerChild(child: ProviderAgent): Subagent {
  return {
    type: "child",
    callId: child.id,
    name: child.title || child.description || child.id,
    model: child.provider === "codex" ? codexModel(child.id) : child.subtitle,
    description: child.description,
    status: child.status,
    createdAt: child.createdAt,
    updatedAt: child.updatedAt,
  }
}

export async function watchSubagents(
  parent: string,
  active: Map<string, Subagent>,
  report: (child: Subagent) => void,
) {
  // subscribe before the first prompt, while the new agent has no children.
  const providers = api.observeEvents(["agent.provider_subagents.update"])
  const managed = daemon.observeAgents({ filter: { labels: { "paseo.parent-agent-id": parent } } })

  function change(child: Subagent) {
    if (child.status === "running") active.set(child.callId, child)
    else active.delete(child.callId)
    report(child)
  }

  function remove(id: string) {
    const child = active.get(id)
    if (child) change({ ...child, status: "canceled", updatedAt: new Date().toISOString() })
  }

  providers.subscribe({
    snapshot() {},
    update(message) {
      if (message.type !== "agent.provider_subagents.update") return
      const event = message.payload
      if (event.kind === "upsert" && event.subagent.parentAgentId === parent) {
        change(providerChild(event.subagent))
      } else if (event.kind === "remove" && event.parentAgentId === parent) {
        remove(event.subagentId)
      }
    },
  })

  function updateManaged(agent: PaseoAgent) {
    const running = agent.status === "running" || agent.status === "initializing"
    if (!running && !active.has(agent.id)) return
    change({
      type: "child",
      callId: agent.id,
      name: agent.title || agent.id,
      model: agent.model,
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
  })
  await Promise.all([providers.ready, managed.ready])
}
