import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { api, daemon } from "../src/daemon.ts"
import { watchSubagents } from "../src/subagents.ts"

test("deny each managed child request once, including pending requests at startup", async t => {
  let observer
  const release = t.mock.fn(async () => {})
  const labels = { "paseo.parent-agent-id": "parent" }
  const child = {
    id: "child", labels, status: "running", title: "Check files",
    pendingPermissions: [{ id: "one", name: "Read" }],
  }
  t.mock.method(api, "observeEvents", () => ({ subscribe() {}, ready: Promise.resolve(), release }))
  t.mock.method(daemon, "observeAgents", ({ filter }) => {
    assert.deepEqual(filter.labels, labels)
    return {
      subscribe(handlers) { observer = handlers },
      ready: Promise.resolve(), release,
    }
  })
  const deny = t.mock.method(daemon, "respondToPermissionAndWait", async () => {})
  const warn = t.mock.fn()
  const close = await watchSubagents("parent", new Map(), () => {}, warn)
  observer.snapshot({ entries: [{ agent: child }] })
  const update = agent => observer.update({ type: "agent_update", payload: { kind: "upsert", agent } })
  update(child)
  update({ ...child, id: "other", labels: { "paseo.parent-agent-id": "elsewhere" } })
  update({ ...child, id: "parent", labels: {} })
  assert.equal(deny.mock.callCount(), 1)
  const [id, request, decision] = deny.mock.calls[0].arguments
  assert.deepEqual([id, request, decision.behavior], ["child", "one", "deny"])
  update({ ...child, id: "sibling" })
  assert.equal(deny.mock.callCount(), 2)
  deny.mock.mockImplementationOnce(async () => { throw new Error("Rejected") })
  update({ ...child, status: "idle", pendingPermissions: [{ id: "two", name: "Plan" }] })
  await setImmediate()
  assert.match(warn.mock.calls[0].arguments[0], /Plan.*Check files.*Rejected/)
  close()
  assert.equal(release.mock.callCount(), 2)
})

test("a late provider snapshot cannot revive a removed child", async t => {
  let observer
  const observation = { subscribe() {}, ready: Promise.resolve(), release() {} }
  t.mock.method(daemon, "observeAgents", () => observation)
  t.mock.method(api, "observeEvents", () => ({ ...observation, subscribe(handler) { observer = handler } }))
  t.mock.method(daemon, "listProviderSubagents", async parentAgentId => {
    observer.update({
      type: "agent.provider_subagents.update",
      payload: { kind: "remove", parentAgentId, subagentId: "gone" },
    })
    return { subagents: ["gone", "live"].map(id => ({ id, status: "running" })) }
  })
  const active = new Map()
  const close = await watchSubagents("parent", active, () => {}, assert.fail, true)
  assert.deepEqual([...active.keys()], ["live"])
  close()
})
