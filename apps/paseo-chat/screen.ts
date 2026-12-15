import { Container, matchesKey, TuiMainScreen, type Terminal, type TuiStopOptions } from "@earendil-works/pi-tui"
import { Transcript } from "./transcript.ts"

const mouseOn = "\x1b[?1006h\x1b[?1000h"
const mouseOff = "\x1b[?1000l\x1b[?1006l"
const beam = "\x1b[6 q"
const defaultCursor = "\x1b[0 q"

export class ChatScreen extends TuiMainScreen {
  readonly transcript = new Transcript(() => this.requestRender())
  readonly activity = new Container()
  private tracking = false
  private lineCount = 0
  private click?: { x: number, y: number, row: number }
  private anchor?: () => number
  private history?: string[]

  constructor(terminal: Terminal, showHardwareCursor = true) {
    super(terminal, showHardwareCursor)
    this.addChild(this.transcript)
    this.addChild(this.activity)
  }

  private get bottom() {
    return Math.max(0, this.lineCount - this.terminal.rows)
  }

  get viewportTop() {
    return this.anchor?.() ?? this.bottom
  }

  private scrollTo(top: number) {
    if (top >= this.bottom) return this.follow()
    this.pin(Math.max(0, top))
    this.requestRender()
  }

  pin(top = this.viewportTop) {
    this.anchor = this.transcript.anchorAt(top)
  }

  follow() {
    if (!this.anchor) return
    this.anchor = undefined
    this.requestRender()
  }

  handleScrollKey(data: string) {
    const page = Math.max(1, this.terminal.rows - 2)
    if (matchesKey(data, "pageUp")) this.scrollTo(this.viewportTop - page)
    else if (matchesKey(data, "pageDown")) this.scrollTo(this.viewportTop + page)
    else if (matchesKey(data, "ctrl+home")) this.scrollTo(0)
    else if (matchesKey(data, "ctrl+end")) this.follow()
    else return false
    return true
  }

  protected override afterTerminalStart() {
    this.terminal.write(beam)
  }

  protected override doRender() {
    const before = this.history ? this.history.length + this.terminal.rows : this.lineCount
    super.doRender()
    if (this.history || this.lineCount >= before) return

    // kitty can pull scrollback into the rows freed by a collapsed panel.
    // unscroll moves the text but leaves the cursor at its screen position.
    const state = this.captureRenderState()
    const rows = state.previousViewportTop - this.bottom
    if (rows <= 0) return
    this.terminal.write(`\x1b[${rows}+T\x1b[${rows}B`)
    this.restoreRenderState({ ...state, previousViewportTop: this.bottom })
  }

  override render(width: number) {
    const lines = super.render(width)
    this.lineCount = lines.length
    const expandable = this.activity.children.some(child => "canExpand" in child && child.canExpand)
    const track = this.bottom > 0 || expandable || this.transcript.canExpand
    if (track !== this.tracking) {
      this.terminal.write(track ? mouseOn : mouseOff)
      this.tracking = track
    }

    const top = this.viewportTop
    if (top >= this.bottom) {
      this.anchor = undefined
      this.history = undefined
      return lines
    }

    // pi-tui clears terminal scrollback if a row above the screen changes.
    // freeze that prefix while browsing and replace only the visible rows.
    if (!this.history) {
      const { previousLines, previousViewportTop } = this.captureRenderState()
      this.history = previousLines.slice(0, previousViewportTop)
    }
    return this.history.concat(lines.slice(top, top + this.terminal.rows))
  }

  handleMouseInput(data: string) {
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(data)
    if (mouse) {
      const button = Number(mouse[1])
      const x = Number(mouse[2]) - 1
      const y = Number(mouse[3]) - 1
      if (button & 64) {
        this.click = undefined
        if (mouse[4] === "M" && (button & 3) < 2) this.scrollTo(this.viewportTop + (button & 1 ? 3 : -3))
      } else if (button === 0 && mouse[4] === "m") {
        if (this.lineCount >= this.terminal.rows) {
          this.dispatchClick(x, y, this.viewportTop + y)
        } else {
          // short chats can start partway down the screen.
          const row = this.captureRenderState().hardwareCursorRow
          this.click = { x, y, row }
          this.terminal.write("\x1b[6n")
        }
      }
      return true
    }

    const cursor = /^\x1b\[(\d+);\d+R$/.exec(data)
    if (!cursor || !this.click) return false
    const { x, y, row } = this.click
    this.click = undefined
    this.dispatchClick(x, y, y + row - Number(cursor[1]) + 1)
    return true
  }

  private dispatchClick(x: number, screenY: number, y: number) {
    const result = this.handleMouse({
      type: "click", button: "left", x, y,
      screenX: x, screenY, width: this.terminal.columns, height: this.lineCount,
      shift: false, alt: false, ctrl: false,
    })
    if (result?.handled) {
      // expanding the live spinner should keep following the turn.
      if (!this.activity.children.includes(result.target.component)) this.pin()
      this.requestRender()
    }
  }

  protected override beforeTerminalStop(options: TuiStopOptions) {
    this.click = undefined
    this.anchor = undefined
    this.history = undefined
    this.terminal.write(mouseOff + defaultCursor)
    this.tracking = false
    super.beforeTerminalStop(options)
  }

  protected override getExitRestorePrefix() {
    return mouseOff + defaultCursor + super.getExitRestorePrefix()
  }
}
