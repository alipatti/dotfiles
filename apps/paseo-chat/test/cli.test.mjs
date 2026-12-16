import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { parseArgs } from "../src/cli.ts"

test("show help without a terminal or daemon", () => {
  const result = spawnSync(process.execPath, ["../src/chat.ts", "--help"], {
    cwd: import.meta.dirname, encoding: "utf8",
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Usage: chat/)
  assert.match(result.stdout, /--continue/)
  assert.match(result.stdout, /chat < prompt.md/)
})

test("keep prompt arguments separate from options", () => {
  assert.deepEqual(parseArgs([]), { resumeLatest: false, prompt: "" })
  assert.deepEqual(parseArgs(["-c", "explain", "this change"]), { resumeLatest: true, prompt: "explain this change" })
  assert.deepEqual(parseArgs(["--", "--help"]), { resumeLatest: false, prompt: "--help" })
})
