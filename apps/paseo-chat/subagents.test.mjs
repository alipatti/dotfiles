import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { api, daemon } from "./daemon.ts"
import { watchChild, watchSubagents } from "./subagents.ts"

const native = { callId: "cedar", providerParentId: "parent", status: "running" }
const assistant = text => ({ type: "assistant_message", text })
const tool = { type: "tool_call", name: "shell", status: "running" }

test("merge live provider messages with history once and stop when collapsed", async t => {
  let update
  t.mock.method(api, "observeEvents", () => ({
    subscribe(handlers) { update = handlers.update },
    ready: Promise.resolve(),
  }))
  t.mock.method(daemon, "observeAgents", () => ({ subscribe() {}, ready: Promise.resolve() }))
  await watchSubagents("parent", new Map(), assert.fail)
  function emit(seq, item, subagentId = "cedar") {
    update({
      type: "agent.provider_subagents.update",
      payload: { kind: "timeline", parentAgentId: "parent", subagentId, seq, item },
    })
  }

  const history = Promise.withResolvers()
  const fetch = t.mock.method(daemon, "fetchProviderSubagentTimeline", () => history.promise)
  const snapshots = []
  const close = watchChild(native, snapshot => snapshots.push(snapshot))
  emit(2, assistant("Started."))
  emit(3, tool)
  history.resolve({
    rows: [
      { seq: 0, item: { type: "notification" } },
      { seq: 1, item: { type: "user_message", text: "Run the test" } },
      { seq: 2, item: assistant("Started.") },
    ],
    window: { maxSeq: 2 },
  })
  await setImmediate()
  assert.deepEqual(snapshots.at(-1), { prompt: "Run the test", output: "Started.", activity: "shell · running" })
  emit(4, assistant("All "))
  emit(4, assistant("All "))
  emit(5, assistant("passed."))
  emit(6, assistant("Elsewhere"), "birch")
  assert.equal(snapshots.at(-1).output, "Started.\n\nAll passed.")
  assert.equal(snapshots.at(-1).activity, undefined)
  close()
  emit(7, assistant("After collapse"))
  assert.equal(snapshots.at(-1).output, "Started.\n\nAll passed.")
  assert.equal(fetch.mock.callCount(), 1)
})

test("watch managed timeline until collapse and use only history for completed children", async t => {
  let update
  const stop = t.mock.fn()
  const subscribe = t.mock.method(daemon, "subscribeAgentTimeline", (id, listener) => {
    assert.equal(id, "pine")
    update = listener
    return Object.assign(stop, { ready: Promise.resolve() })
  })
  const entries = [{ item: assistant("Hello") }, { item: { type: "user_message", text: "A follow-up" } }]
  t.mock.method(daemon, "fetchAgentTimeline", async () => ({ entries, window: { maxSeq: entries.length } }))
  const snapshots = []
  const record = snapshot => snapshots.push(snapshot)
  const close = watchChild({ callId: "pine", status: "running" }, record)
  await setImmediate()
  assert.equal(snapshots.at(-1).prompt, undefined)
  const item = assistant("Done")
  update({ type: "agent_stream", payload: { seq: 3, event: { type: "timeline", item } } })
  assert.equal(snapshots.at(-1).output, "Hello\n\nDone")
  close()
  assert.equal(stop.mock.callCount(), 1)
  entries.push({ item }, { item: tool })
  const stopFinal = watchChild({ callId: "pine", status: "completed" }, record)
  await setImmediate()
  assert.equal(subscribe.mock.callCount(), 1)
  assert.equal(snapshots.at(-1).output, "Hello\n\nDone")
  assert.equal(snapshots.at(-1).activity, undefined)
  stopFinal()
})

test("discard late history after closing and report a failed fetch while open", async t => {
  const pending = Promise.withResolvers()
  t.mock.method(daemon, "fetchProviderSubagentTimeline", () => pending.promise)
  const report = t.mock.fn()
  const close = watchChild(native, report)
  close()
  const stop = watchChild(native, report)
  pending.reject(new Error("Disconnected"))
  await setImmediate()
  assert.equal(report.mock.callCount(), 1)
  assert.match(report.mock.calls[0].arguments[0].error, /Disconnected/)
  stop()
})
