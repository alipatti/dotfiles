import { openSync } from "node:fs"
import { text } from "node:stream/consumers"
import { ReadStream } from "node:tty"
import { Command } from "commander"

export type ChatOptions = {
  prompt?: string
  continue?: boolean
  resume?: boolean
  model?: string
  listModels?: boolean
  background?: boolean
}

export function parseArgs(args: string[]) {
  const command = new Command()
    .name("chat")
    .description("Start an interactive Paseo chat in the current directory.")
    .argument("[prompt...]", "send an initial message")
    .option("--background", "detach once Paseo accepts the prompt")
    .option("-c, --continue", "resume the latest chat in this directory")
    .option("--resume", "choose a chat to resume in this directory")
    .option("--model <provider/model>", "use a Paseo model")
    .option("--list-models", "print available Paseo model IDs and exit")
    .showHelpAfterError("Run chat --help for usage.")
    .addHelpText("after", `
Examples:
  chat "Explain the latest commit"
  chat --background "Run the tests"
  chat --continue "Run the tests"
  chat < prompt.md
  echo "Summarize the changes" | chat

If you supply both a prompt and standard input, chat appends the input
to the prompt in the same message.

Press Ctrl+Enter to send, Enter for a new line, Ctrl+C to interrupt,
or Ctrl+D with an empty prompt to exit.`)
    .parse(args, { from: "user" })

  return { ...command.opts<ChatOptions>(), prompt: command.args.join(" ") }
}

export async function readOptions() {
  const options = parseArgs(process.argv.slice(2))
  if (options.listModels || process.stdin.isTTY) return options

  try {
    const input = await text(process.stdin)
    options.prompt = [options.prompt, input].filter(Boolean).join("\n\n")
    if (options.background && !options.resume) return options
    // pi-tui reads keyboard events directly from process.stdin.
    const terminal = new ReadStream(openSync("/dev/tty", "r"))
    Object.defineProperty(process, "stdin", { value: terminal, configurable: true })
    return options
  } catch (error) {
    console.error("Could not read the prompt or open an interactive terminal:", error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
