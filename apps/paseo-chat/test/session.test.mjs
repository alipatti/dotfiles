import assert from "node:assert/strict"
import { test } from "node:test"
import { api, daemon } from "../src/daemon.ts"
import { initialModel } from "../src/config.ts"
import { Session } from "../src/session.ts"

test("reuse the workspace and agent after failures at each setup step", async t => {
  const session = new Session()
  const timeline = t.mock.fn()
  const subscribe = t.mock.fn(() => Object.assign(timeline, { ready: Promise.resolve() }))
  const stopQueue = t.mock.fn()
  const create = t.mock.fn(async () => ({ id: "id", timeline: { subscribe }, queue: { subscribe: () => stopQueue } }))
  const workspace = t.mock.method(api.workspaces, "create", async () => ({ agents: { create } }))
  const release = t.mock.fn(async () => {})
  const observe = () => ({ subscribe() {}, ready: Promise.resolve(), release })
  t.mock.method(api, "observeEvents", observe)
  const agents = t.mock.method(daemon, "observeAgents", observe)
  const handlers = { receive: assert.fail, child() {}, warn: assert.fail, watch: () => () => {} }
  const open = () => session.open("task", initialModel, new AbortController().signal, handlers)
  create.mock.mockImplementationOnce(async () => { throw new Error("Provider unavailable") })
  await assert.rejects(open(), /Provider unavailable/)
  agents.mock.mockImplementationOnce(() => ({ ...observe(), ready: Promise.reject(new Error("Unavailable")) }))
  await assert.rejects(open(), /Unavailable/)
  assert.equal(session.agent, undefined)
  assert.equal(subscribe.mock.callCount(), 0)
  assert.equal(release.mock.callCount(), 2)
  subscribe.mock.mockImplementationOnce(receive => {
    receive({ event: { type: "error", error: "Timeline unavailable" } })
    return Object.assign(timeline, { ready: Promise.reject(new Error("Timeline unavailable")) })
  })
  await assert.rejects(open(), /Timeline unavailable/)
  assert.equal(timeline.mock.callCount(), 1)
  await open()
  assert.equal(session.agent.id, "id")
  assert.equal(workspace.mock.callCount(), 1)
  assert.equal(create.mock.callCount(), 2)
  assert.equal(subscribe.mock.callCount(), 2)
  session.close()
  assert.equal(stopQueue.mock.callCount(), 1)
  assert.equal(timeline.mock.callCount(), 2)
  assert.equal(release.mock.callCount(), 6)
})
