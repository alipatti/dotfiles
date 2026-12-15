import { TuiMainScreen, type TuiStopOptions } from "@earendil-works/pi-tui"

const beam = "\x1b[6 q"
const defaultCursor = "\x1b[0 q"

export class ChatScreen extends TuiMainScreen {
  private lineCount = 0

  protected override afterTerminalStart() {
    this.terminal.write(beam)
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
    const top = Math.max(0, this.lineCount - this.terminal.rows)
    const rows = state.previousViewportTop - top
    if (rows <= 0) return
    this.terminal.write(`\x1b[${rows}+T\x1b[${rows}B`)
    this.restoreRenderState({ ...state, previousViewportTop: top })
  }

  protected override beforeTerminalStop(options: TuiStopOptions) {
    this.terminal.write(defaultCursor)
    super.beforeTerminalStop(options)
  }

  protected override getExitRestorePrefix() {
    return defaultCursor + super.getExitRestorePrefix()
  }
}
