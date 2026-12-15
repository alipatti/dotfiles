import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)

export const clipboard = {
  async readImage() {
    // kitten reads the local clipboard over the tty, even through ssh.
    // let it consume the terminal replies before pi-tui resumes reading keys.
    process.stdin.pause()
    try {
      const { stdout } = await run("kitten", ["clipboard", "-g", "-m", "image/png", "/dev/stdout"], {
        encoding: "buffer", maxBuffer: 20 * 1024 * 1024, timeout: 30_000,
      })
      if (!stdout.length) throw new Error("No image on the clipboard")
      return { bytes: stdout, mimeType: "image/png" }
    } catch (error) {
      if (error instanceof Error && "stderr" in error && Buffer.isBuffer(error.stderr) && error.stderr.length) {
        throw new Error(error.stderr.toString().trim().replace(/^Error: /, ""))
      }
      throw error
    } finally {
      process.stdin.resume()
    }
  },
}
