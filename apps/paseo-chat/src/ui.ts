import {
  CombinedAutocompleteProvider,
  Container, Editor, KeybindingsManager, Loader, ProcessTerminal,
  getKeybindings, SelectList, type SelectItem, type SelectListLayoutOptions,
  type SlashCommand, truncateToWidth, setCapabilityOverrides, setKeybindings, TUI_KEYBINDINGS,
} from "@earendil-works/pi-tui"
import type { PaseoAgentQueueState } from "@getpaseo/client"
import { editorKeys, initialModel, keys, type Model } from "./config.ts"
import { daemon } from "./daemon.ts"
import { ChatScreen } from "./screen.ts"
import type { DraftAttachment } from "./session.ts"
import { Status } from "./status.ts"
import { clean, color, prompt } from "./style.ts"
import { agentLabel } from "./tools.ts"
import { Transcript } from "./transcript.ts"
import type { Subagent } from "./subagents.ts"

class Prompt extends Editor {
  private marker: string
  private menuInput = ""

  constructor(marker = prompt) {
    super(ui, { borderColor: color.gray, selectList: selectTheme }, { paddingX: 2 })
    this.marker = marker

    // pi-tui builds its own list for each new set of suggestions.
    const createList = this["createAutocompleteList"].bind(this)
    let menuHeight = 0
    this["createAutocompleteList"] = (prefix: string, items: SelectItem[]) => {
      const list = preventWrap(createList(prefix, items), items)
      this.menuInput = this.beforeCursor()
      const select = list.onSelect
      list.onSelect = item => {
        if (this.menuInput === this.beforeCursor()) select?.(item)
      }

      // keep the status line in place as the list narrows.
      if (!this.isShowingAutocomplete()) menuHeight = 0
      const render = list.render.bind(list)
      list.render = width => {
        const lines = render(width)
        menuHeight = Math.max(menuHeight, lines.length)
        while (lines.length < menuHeight) lines.push("")
        return lines
      }
      return list
    }
  }

  private beforeCursor() {
    const { line, col } = this.getCursor()
    return this.getLines()[line].slice(0, col)
  }

  override handleInput(data: string) {
    if (!this.isShowingAutocomplete()) return super.handleInput(data)

    // let tab request fresh matches while the previous list is still visible.
    const before = this.beforeCursor()
    if (before !== this.menuInput && getKeybindings().matches(data, "tui.input.tab")) {
      this["cancelAutocomplete"]()
    }

    const token = this["autocompleteStartToken"]
    super.handleInput(data)
    // pi-tui skips the usual refresh for edits like deleting a whole word.
    if (this.isShowingAutocomplete() && token === this["autocompleteStartToken"] && before !== this.beforeCursor()) {
      this["updateAutocomplete"]()
    }
  }

  // let enter fall through to newline. tab applies the highlighted suggestion.
  protected override confirmAutocomplete() {
    return "none" as const
  }

  override render(width: number) {
    const lines = super.render(width)
    lines[1] = this.marker + lines[1].slice(2)
    return lines
  }
}

const slashCommand = /^\/[^\s/]*$/
const localCommands = [
  { name: "model", description: "Choose provider, model, and reasoning effort" },
  { name: "clear", description: "Start a fresh conversation" },
  { name: "archive", description: "Archive this conversation and start fresh" },
  { name: "resume", description: "Resume a chat in this folder" },
  { name: "desktop", description: "Open this chat in Paseo Desktop and detach" },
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
    const slash = row === 0 && slashCommand.test(lines[0].slice(0, col))
    if (slash) await this.providerCommands().catch(() => [])
    const result = await super.getSuggestions(...args)
    return slash || result?.prefix.startsWith("@") ? result : null
  }
}

setCapabilityOverrides({ images: "kitty" })
setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, editorKeys))

export const ui = new ChatScreen(new ProcessTerminal(), true)

export const transcript = new Transcript(() => ui.requestRender())
export const activity = new Container()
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

export function createPrompt(marker?: string) {
  return new Prompt(marker)
}

// distinguish attachments from literal "[Image #1]" in typed or pasted text.
const attachmentMarker = /\u2063(\[(?:Image|Attachment) #\d+\])/g

class ChatPrompt extends Prompt {
  private attachments = new Map<string, DraftAttachment>()
  completions = new ChatCompletions(initialModel)

  // use the same paste expansion and draft reset as a normal submission.
  submitWith(handler: (text: string) => void) {
    const previous = this.onSubmit
    this.onSubmit = handler
    try {
      this["submitValue"]()
    } finally {
      this.onSubmit = previous
    }
  }

  setCommandSource(model: Model, agentId?: string) {
    this.completions = new ChatCompletions(model, agentId)
    this.setAutocompleteProvider(this.completions)
  }

  constructor() {
    super()
    this.setAutocompleteProvider(this.completions)
    let lastPaste: { raw: string, line: number, col: number } | undefined
    this.onChange = () => { lastPaste = undefined }
    // hook complete bracketed pastes so pi-tui still handles buffering and filtering.
    const paste = this["handlePaste"].bind(this)
    this["handlePaste"] = (raw: string) => {
      const { line, col } = this.getCursor()
      const id = this["pasteCounter"]
      if (lastPaste?.raw === raw && lastPaste.line === line && lastPaste.col === col) {
        const text = this["pastes"].get(id)
        if (text) {
          // backspace removes the marker and saves the undo snapshot for both steps.
          this["handleBackspace"]()
          this["cancelAutocomplete"]()
          this["insertTextAtCursorInternal"](text)
          return
        }
      }
      paste(raw)
      if (this["pasteCounter"] > id) lastPaste = { raw, ...this.getCursor() }
    }

    // pi-tui uses this private hook for cursor movement, wrapping, and deletion.
    // merge attachment markers into single segments alongside its large text pastes.
    const segment = this["segment"].bind(this)
    this["segment"] = (text: string, mode: string) => {
      const parts = segment(text, mode)
      if (!this.attachments.size || !text.includes("\u2063")) return parts
      const markers = new Map<number, string>()
      for (const match of text.matchAll(attachmentMarker)) {
        if (this.attachments.has(match[0])) markers.set(match.index, match[0])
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
    return super.render(width).map(line => line.replace(attachmentMarker, "$1"))
  }

  clearDraft() {
    this.attachments.clear()
    this.setText("")
  }

  insertAttachment(image: DraftAttachment) {
    const label = !("type" in image) || (image.type === "uploaded_file" && image.role === "image") ? "Image" : "Attachment"
    const marker = `\u2063[${label} #${this.attachments.size + 1}]`
    this.attachments.set(marker, image)
    this.insertTextAtCursor(marker)
  }

  takeAttachments(prompt: string) {
    // keep deleted attachments available for undo until the draft is submitted.
    const draft: DraftAttachment[] = []
    const text = prompt.replace(attachmentMarker, (marker, label) => {
      const image = this.attachments.get(marker)
      if (!image) return label
      draft.push(image)
      return ""
    }).trim()
    const markers = this.attachments
    this.attachments = new Map()
    const restore = () => {
      // a new draft may have arrived while the upload was in flight.
      if (this.getText()) return
      this.attachments = markers
      this.setText(prompt)
    }
    return { text, draft, display: prompt.replace(attachmentMarker, "$1"), restore }
  }
}

export const editor = new ChatPrompt()

export function queueLines(queue: PaseoAgentQueueState | undefined, width: number) {
  if (!queue?.items.length) return []
  const label = queue.held ? "Paused" : "Queued"
  const lines = queue.items.slice(0, 3).map(item => {
    const text = clean(item.text).replace(/\s+/g, " ").trim() || "[Image]"
    return color.dim(truncateToWidth(`  ${label} · ${text}`, width))
  })
  if (queue.items.length > 3) lines.push(color.dim(truncateToWidth(`  +${queue.items.length - 3} more`, width)))
  return lines
}

export const composer = new Container()
composer.addChild(editor)

export const status = new Status(ui)
ui.addChild(transcript)
ui.addChild(activity)
ui.addChild(composer)
ui.addChild(status)
ui.setFocus(editor)

export class Spinner extends Loader {
  expanded = false
  private agents: string[] = []
  private task = "Thinking…"

  constructor() {
    super(ui, color.yellow, color.dim)
    this.setMessage(this.task)
  }

  showAgents(children: Iterable<Subagent>) {
    this.agents = Array.from(children, agentLabel)
    this.setMessage(this.task)
  }

  override setMessage(task: string) {
    this.task = task
    const n = this.agents.length
    super.setMessage(n ? `${task} · ${n} subagent${n === 1 ? "" : "s"} running [${keys.toggleAgents}]` : task)
  }

  override render(width: number) {
    const lines = super.render(width)
    if (this.expanded) {
      for (const label of this.agents) lines.push(truncateToWidth("   " + color.dim(label), width))
    }
    return lines
  }
}
