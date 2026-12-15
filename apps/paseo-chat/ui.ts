import {
  CombinedAutocompleteProvider,
  Container, Editor, KeybindingsManager, Loader, ProcessTerminal,
  getKeybindings, SelectList, type SelectItem, type SelectListLayoutOptions,
  type SlashCommand, type TuiMouseEvent,
  setKeybindings, Text, TUI_KEYBINDINGS,
} from "@earendil-works/pi-tui"
import { editorKeys, initialModel, type Model } from "./config.ts"
import { daemon } from "./daemon.ts"
import { ChatScreen } from "./screen.ts"
import { Status } from "./status.ts"
import { color, markdown } from "./style.ts"
import { ToolRow } from "./tools.ts"
import type { Subagent } from "./subagents.ts"

const prompt = color.whiteBright("❯ ")

class Prompt extends Editor {
  constructor() {
    super(ui, { borderColor: color.gray, selectList: selectTheme }, { paddingX: 2 })
  }

  // let enter fall through to newline. tab and clicks apply the highlighted suggestion.
  protected override confirmAutocomplete() {
    return "none" as const
  }

  override render(width: number) {
    const lines = super.render(width)
    lines[1] = prompt + lines[1].slice(2)
    return lines
  }
}

const localCommands = [
  { name: "model", description: "Choose provider, model, and reasoning effort" },
  { name: "clear", description: "Start a fresh conversation" },
]

class ChatCompletions extends CombinedAutocompleteProvider {
  private catalog?: Promise<SlashCommand[]>
  private load: () => Promise<SlashCommand[]>

  constructor(model: Model, agentId?: string) {
    const menu: SlashCommand[] = [...localCommands]
    super(menu, process.cwd(), "fd")
    this.load = async () => {
      const result = await daemon.listCommands(agentId ? { agentId } : {
        agentId: "draft", draftConfig: { ...model, cwd: process.cwd() },
      })
      if (result.error) throw new Error(result.error)
      const commands = result.commands.filter(c =>
        (c.kind === "skill" || c.name === "compact") && !localCommands.some(item => item.name === c.name)
      )
      menu.push(...commands)
      return commands
    }
  }

  providerCommands() {
    return this.catalog ??= this.load().catch(error => {
      this.catalog = undefined
      throw error
    })
  }

  override async getSuggestions(...args: Parameters<CombinedAutocompleteProvider["getSuggestions"]>) {
    const [lines, row, col] = args
    const slash = row === 0 && /^\/[^\s/]*$/.test(lines[0].slice(0, col))
    if (slash) await this.providerCommands().catch(() => [])
    const result = await super.getSuggestions(...args)
    return slash || result?.prefix.startsWith("@") ? result : null
  }
}

setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, editorKeys))

export const ui = new ChatScreen(new ProcessTerminal(), true)
export const transcript = new Container()
export const activity = ui.activity
const selectTheme = {
  selectedPrefix: color.cyan,
  selectedText: color.bold,
  description: color.dim,
  scrollInfo: color.dim,
  noMatch: color.dim,
}

function preventWrap(list: SelectList, items: SelectItem[]) {
  const handleInput = list.handleInput.bind(list)
  list.handleInput = data => {
    const kb = getKeybindings()
    const item = list.getSelectedItem()
    if (item === items[0] && kb.matches(data, "tui.select.up")) return
    if (item === items.at(-1) && kb.matches(data, "tui.select.down")) return
    handleInput(data)
  }
  return list
}

export function createPicker(items: SelectItem[], visible: number, layout?: SelectListLayoutOptions) {
  return preventWrap(new SelectList(items, visible, selectTheme, layout), items)
}

export function createPrompt() {
  return new Prompt()
}

type Image = { bytes: Uint8Array, mimeType: string }
// distinguish attachments from literal "[Image #1]" in typed or pasted text.
const imageMarker = /\u2063(\[Image #\d+\])/g

class ChatPrompt extends Prompt {
  private images = new Map<string, Image>()
  completions = new ChatCompletions(initialModel)

  setCommandSource(model: Model, agentId?: string) {
    this.completions = new ChatCompletions(model, agentId)
    this.setAutocompleteProvider(this.completions)
  }

  constructor() {
    super()
    this.setAutocompleteProvider(this.completions)
    // pi-tui builds its own list for each new set of suggestions.
    const createList = this["createAutocompleteList"].bind(this)
    this["createAutocompleteList"] = (prefix: string, items: SelectItem[]) =>
      preventWrap(createList(prefix, items), items)
    // clear stale matches before tab can replace the wrong prefix during a new search.
    this.onChange = () => {
      if (this.isShowingAutocomplete()) this.setAutocompleteProvider(this.completions)
    }
    // pi-tui uses this private hook for cursor movement, wrapping, and deletion.
    // merge image markers into single segments alongside its large text pastes.
    const segment = this["segment"].bind(this)
    this["segment"] = (text: string, mode: string) => {
      const parts = segment(text, mode)
      if (!this.images.size || !text.includes("\u2063")) return parts
      const markers = new Map<number, string>()
      for (const match of text.matchAll(imageMarker)) {
        if (this.images.has(match[0])) markers.set(match.index, match[0])
      }
      const merged = []
      let end = 0
      for (const part of parts) {
        if (part.index < end) continue
        const marker = markers.get(part.index)
        if (marker) end = part.index + marker.length
        merged.push(marker ? { ...part, segment: marker } : part)
      }
      return merged
    }
  }

  override render(width: number) {
    return super.render(width).map(line => line.replace(imageMarker, "$1"))
  }

  clearDraft() {
    this.images.clear()
    this.setText("")
  }

  insertImage(image: Image) {
    const marker = `\u2063[Image #${this.images.size + 1}]`
    this.images.set(marker, image)
    this.insertTextAtCursor(marker)
  }

  takeImages(prompt: string) {
    // keep deleted images available for undo until the draft is submitted.
    const images: Image[] = []
    const text = prompt.replace(imageMarker, (marker, label) => {
      const image = this.images.get(marker)
      if (!image) return label
      images.push(image)
      return ""
    }).trim()
    this.images.clear()
    return { text, images, display: prompt.replace(imageMarker, "$1") }
  }
}

export const editor = new ChatPrompt()
ui.wantsMouse = () => editor.isShowingAutocomplete()
export const composer = new Container()
composer.addChild(editor)

export const status = new Status(ui)
ui.addChild(transcript)
ui.addChild(activity)
ui.addChild(composer)
ui.addChild(status)
ui.setFocus(editor)

export class Spinner extends Loader {
  private expanded = false
  private panel = new Container()
  private task = "Thinking…"
  private rows = new Map<string, ToolRow>()

  constructor() {
    super(ui, color.yellow, color.dim, "Thinking…")
  }

  showAgents(children: Subagent[]) {
    this.panel.clear()
    const active = new Map<string, ToolRow>()
    for (const child of children) {
      const row = this.rows.get(child.callId) ?? new ToolRow(() => ui.requestRender())
      row.update(child)
      active.set(child.callId, row)
      this.panel.addChild(row)
    }
    for (const [id, row] of this.rows) {
      if (!active.has(id)) row.setVisible(false)
    }
    this.rows = active
    if (!children.length) this.panel.addChild(new Text(color.dim("No running subagents"), 3, 0))
    this.setMessage(this.task)
  }

  override setMessage(task: string) {
    this.task = task
    const n = this.rows.size
    super.setMessage(n ? `${task} · ${n} subagent${n === 1 ? "" : "s"} running` : task)
  }

  handleMouse(event: TuiMouseEvent) {
    const offset = super.render(event.width).length
    if (event.y > 0 && event.y < offset) {
      this.expanded = !this.expanded
      for (const row of this.rows.values()) row.setVisible(this.expanded)
      return { handled: true }
    }
    if (this.expanded) {
      return this.panel.handleMouse({ ...event, y: event.y - offset, height: event.height - offset })
    }
  }

  hide() {
    this.stop()
    this.expanded = false
    for (const row of this.rows.values()) row.setVisible(false)
  }

  override render(width: number) {
    const lines = super.render(width)
    return this.expanded ? lines.concat(this.panel.render(width)) : lines
  }
}

export function message(text: string) {
  transcript.addChild(new Text("\n" + text, 0, 0))
  ui.requestRender()
}

export function userMessage(text: string) {
  const first = transcript.children.length === 0
  const styled = text.replace(/(?<!`)`([^`\n]+)`(?!`)/g, (_, code) => color.blue(code))
  const block = new Text(styled, 2, 0)
  transcript.addChild({
    invalidate: () => block.invalidate(),
    render(width) {
      const lines = block.render(width).map((line, index) =>
        color.bgGray(index === 0 ? prompt + line.slice(2) : line)
      )
      return [first ? color.gray("─".repeat(width)) : "", ...lines]
    },
  })
  ui.requestRender()
}

export function completed(start: number) {
  const seconds = Math.round((performance.now() - start) / 1000)
  const duration = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  message(color.dim(`✻ Worked for ${duration} · done ${time}`))
}

export function reply() {
  const block = markdown("", 2)
  transcript.addChild({
    invalidate: () => block.invalidate(),
    render(width) {
      const [first, ...rest] = block.render(width)
      if (!first) return []
      return ["", color.whiteBright("● ") + first.slice(2), ...rest]
    },
  })
  let text = ""
  return (chunk: string) => {
    text += chunk
    block.setText(text)
    ui.requestRender()
  }
}
