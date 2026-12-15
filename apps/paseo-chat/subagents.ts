import type { PaseoAgent } from "@getpaseo/client"
import { api, daemon } from "./daemon.ts"

type ProviderAgent = Awaited<ReturnType<typeof daemon.listProviderSubagents>>["subagents"][number]

export type Subagent = {
  type: "child"
  callId: string
  provider: ProviderAgent["provider"]
  providerParentId?: string
  name: string
  model?: string | null
  subtitle?: string | null
  description?: string | null
  status: ProviderAgent["status"]
  createdAt: string
  updatedAt: string
}

export function providerChild(child: ProviderAgent): Subagent {
  return {
    type: "child",
    callId: child.id,
    provider: child.provider,
    providerParentId: child.parentAgentId,
    name: child.title || child.description || child.id,
    subtitle: child.subtitle,
    description: child.description,
    status: child.status,
    createdAt: child.createdAt,
    updatedAt: child.updatedAt,
  }
}

export type ChildSnapshot = { prompt?: string, output?: string, activity?: string, error?: string }
type Row = Awaited<ReturnType<typeof daemon.fetchProviderSubagentTimeline>>["rows"][number]
type Delta = Pick<Row, "seq" | "item">

type Listener = (snapshot: ChildSnapshot) => void
type Feed = {
  listeners: Set<Listener>
  latest?: ChildSnapshot
  receive: (delta: Delta) => void
  close: () => void
}
const feeds = new Map<string, Feed>()

// the spinner and transcript can show the same running child.
export function watchChild(child: Subagent, report: Listener) {
  const key = `${child.providerParentId}/${child.callId}`
  const live = child.status === "running"
  const feed = (live && feeds.get(key)) || readTimeline(child)
  if (live) feeds.set(key, feed)
  feed.listeners.add(report)
  if (feed.latest) report(feed.latest)
  return () => {
    feed.listeners.delete(report)
    if (!feed.listeners.size) {
      feed.close()
      if (feeds.get(key) === feed) feeds.delete(key)
    }
  }
}

function readTimeline(child: Subagent): Feed {
  const { callId, providerParentId, status } = child
  const feed: Feed = { listeners: new Set(), receive, close }
  let closed = false
  let pending: Delta[] | undefined = []
  let lastSeq = -1
  let first = true
  let previous: Extract<Row["item"], { type: "assistant_message" }> | undefined
  const snapshot: ChildSnapshot = {}

  function report() {
    feed.latest = { ...snapshot }
    for (const listener of feed.listeners) listener(feed.latest)
  }

  function append(item: Row["item"], projected = false) {
    // a follow-up after the child's first response isn't its launch prompt.
    if (first && item.type === "user_message") snapshot.prompt = item.text
    if (item.type !== "notification") first = false
    if (item.type === "assistant_message") {
      const continuation = !projected && previous && previous.messageId === item.messageId
      const text = item.text.replace(/^\n\n---\n\n/, "")
      const separator = snapshot.output && (!continuation || text !== item.text) ? "\n\n" : ""
      snapshot.output = (snapshot.output ?? "") + separator + text
      snapshot.activity = undefined
    } else if (item.type === "tool_call" && status === "running") {
      snapshot.activity = `${item.name} · ${item.status}`
    }
    previous = item.type === "assistant_message" ? item : undefined
  }

  function receive(delta: Delta) {
    if (closed || delta.seq <= lastSeq) return
    if (pending) {
      pending.push(delta)
      return
    }
    lastSeq = delta.seq
    append(delta.item)
    if (["assistant_message", "tool_call", "user_message"].includes(delta.item.type)) report()
  }

  const subscription = status === "running" && !providerParentId
    ? daemon.subscribeAgentTimeline(callId, message => {
        if (message.type !== "agent_stream") return
        const { event, seq } = message.payload
        if (event.type === "timeline" && seq != null) receive({ item: event.item, seq })
      })
    : undefined

  // subscribe first, then replay only events newer than the projected history.
  async function load() {
    if (subscription) await subscription.ready
    if (closed) return
    const options = { direction: "after", limit: 0 } as const
    const history = providerParentId
      ? await daemon.fetchProviderSubagentTimeline(providerParentId, callId, options)
      : await daemon.fetchAgentTimeline(callId, { ...options, projection: "projected" })
    if (closed) return
    for (const row of "rows" in history ? history.rows : history.entries) append(row.item, true)
    lastSeq = history.window?.maxSeq ?? -1
    const buffered = pending
    pending = undefined
    report()
    for (const delta of buffered ?? []) receive(delta)
  }
  function close() {
    if (closed) return
    closed = true
    pending = undefined
    subscription?.()
  }
  void load().catch(error => {
    if (closed) return
    close()
    snapshot.error = String(error)
    report()
  })
  return feed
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
      } else if (event.kind === "timeline" && event.parentAgentId === parent) {
        feeds.get(`${parent}/${event.subagentId}`)?.receive(event)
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
  })
  const close = () => {
    void providers.release()
    void managed.release()
  }
  try {
    await Promise.all([providers.ready, managed.ready])
    return close
  } catch (error) {
    close()
    throw error
  }
}
