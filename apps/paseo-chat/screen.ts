import { Container, TuiMainScreen, type TuiStopOptions } from "@earendil-works/pi-tui"
import { isToolHeader } from "./tools.ts"

const mouseOn = "\x1b[?1006h\x1b[?1000h"
const mouseOff = "\x1b[?1000l\x1b[?1006l"
const beam = "\x1b[6 q"
const defaultCursor = "\x1b[0 q"

export class ChatScreen extends TuiMainScreen {
  readonly activity = new Container()
  wantsMouse?: () => boolean
  private tracking = false
  private lineCount = 0
  private click?: { x: number, y: number, row: number }
  private scrolling?: NodeJS.Timeout

  protected override afterTerminalStart() {
    this.terminal.write(beam)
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

  override render(width: number) {
    const lines = super.render(width)
    this.lineCount = lines.length
    const visible = !this.scrolling && (this.activity.children.length > 0 || this.wantsMouse?.() ||
      lines.slice(-this.terminal.rows).some(isToolHeader))
    if (visible !== this.tracking) {
      this.terminal.write(visible ? mouseOn : mouseOff)
      this.tracking = visible
    }
    return lines
  }

  // kitty reports screen coordinates. the inline transcript can start partway
  // down the screen, so anchor each click to the editor's hardware cursor.
  handleClick(data: string) {
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(data)
    if (mouse) {
      if (Number(mouse[1]) & 64) {
        // release the mouse so kitty handles the rest of the scroll gesture.
        this.terminal.write(mouseOff)
        this.tracking = false
        clearTimeout(this.scrolling)
        this.scrolling = setTimeout(() => {
          this.scrolling = undefined
          this.requestRender()
        }, 1500)
      } else if (mouse[1] === "0" && mouse[4] === "m") {
        const row = this.captureRenderState().hardwareCursorRow
        this.click = { x: Number(mouse[2]) - 1, y: Number(mouse[3]) - 1, row }
        this.terminal.write("\x1b[6n")
      }
      return true
    }

    const cursor = /^\x1b\[(\d+);\d+R$/.exec(data)
    if (!cursor || !this.click) return false
    const { x, y, row } = this.click
    this.click = undefined
    const result = this.handleMouse({
      type: "click", button: "left", x, y: y + row - Number(cursor[1]) + 1,
      screenX: x, screenY: y, width: this.terminal.columns, height: this.captureRenderState().previousLines.length,
      shift: false, alt: false, ctrl: false,
    })
    if (result?.handled) this.requestRender()
    return true
  }

  protected override beforeTerminalStop(options: TuiStopOptions) {
    clearTimeout(this.scrolling)
    this.terminal.write(mouseOff + defaultCursor)
    this.tracking = false
    super.beforeTerminalStop(options)
  }

  protected override getExitRestorePrefix() {
    return mouseOff + defaultCursor + super.getExitRestorePrefix()
  }
}
