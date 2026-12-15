import { type Container, TuiMainScreen, type TuiStopOptions } from "@earendil-works/pi-tui"

const beam = "\x1b[6 q"
const defaultCursor = "\x1b[0 q"

// config/kitty/paseo.py reads the offset after kitty has processed the redraw.
function kittyChat(value?: string) {
  const encoded = value === undefined ? "" : "=" + Buffer.from(value).toString("base64")
  return `\x1b]1337;SetUserVar=paseo_chat${encoded}\x07`
}

export class ChatScreen extends TuiMainScreen {
  private lineCount = 0

  private get bottom() {
    return Math.max(0, this.lineCount - this.terminal.rows)
  }

  protected override afterTerminalStart() {
    this.terminal.write(beam)
    this.terminal.write(kittyChat("active"))
  }

  keepPosition(transcript: Container, offset: number, toggle: () => void) {
    if (!offset) return toggle()

    // only the expansion keys change the layout here. keep the first visible
    // block and the line within it, clamping to its header if it collapses.
    const height = (index: number) => transcript.children[index].render(this.terminal.columns).length
    let line = this.bottom - offset
    let index = 0
    while (index < transcript.children.length) {
      const rows = height(index)
      if (line < rows) break
      line -= rows
      index++
    }

    toggle()
    this.rewindChat()
    this.renderNow()

    if (index < transcript.children.length) line = Math.min(line, height(index) - 1)
    for (let i = 0; i < index; i++) line += height(i)
    const target = Math.max(0, this.bottom - line)
    this.terminal.write(kittyChat(String(target)))
  }

  // pi-tui otherwise clears the entire terminal history when a changed
  // tool is above the screen. pull just the chat back for a normal redraw.
  private rewindChat() {
    const state = this.captureRenderState()
    const top = state.previousViewportTop
    if (!top) return
    this.terminal.write(`\x1b[${top}+T`)
    this.restoreRenderState({
      ...state,
      previousLines: state.previousLines.slice(0, this.terminal.rows),
      previousViewportTop: 0,
      hardwareCursorRow: state.hardwareCursorRow - top,
      cursorRow: state.cursorRow - top,
    })
  }

  override render(width: number) {
    const lines = super.render(width)
    this.lineCount = lines.length
    return lines
  }

  protected override doRender() {
    const before = this.lineCount
    super.doRender()
    if (this.lineCount >= before) return

    // kitty can pull scrollback into the rows freed by a collapsed panel.
    // unscroll moves the text but leaves the cursor at its screen position.
    const state = this.captureRenderState()
    const rows = state.previousViewportTop - this.bottom
    if (rows <= 0) return
    this.terminal.write(`\x1b[${rows}+T\x1b[${rows}B`)
    this.restoreRenderState({ ...state, previousViewportTop: this.bottom })
  }

  protected override beforeTerminalStop(options: TuiStopOptions) {
    this.terminal.write(kittyChat() + defaultCursor)
    super.beforeTerminalStop(options)
  }

  protected override getExitRestorePrefix() {
    return kittyChat() + defaultCursor + super.getExitRestorePrefix()
  }
}
