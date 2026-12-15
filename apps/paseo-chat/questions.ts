import { matchesKey, type SelectList, stripTerminalSequences as clean, Text, type TuiMouseEvent } from "@earendil-works/pi-tui"
import type { AgentPermissionRequest, AgentPermissionResponse } from "@getpaseo/protocol/agent-types"
import { keys } from "./config.ts"
import { color } from "./style.ts"
import { createPicker, createPrompt } from "./ui.ts"

type Question = {
  header: string
  question: string
  options: { label: string, description?: string, preview?: string }[]
  multiSelect?: boolean
  allowOther?: boolean
  isOther?: boolean
  allowEmpty?: boolean
  placeholder?: string
}

class Field {
  question: Question
  private selected = new Set<number>()
  private list?: SelectList
  private editor?: ReturnType<typeof createPrompt>
  private editing = false
  private listStart = 0

  constructor(question: Question) {
    this.question = question
    const { options, multiSelect, allowOther, isOther } = question
    if (!options.length || allowOther || isOther) {
      this.editor = createPrompt()
      this.editor.focused = true
      this.editor.disableSubmit = true
      this.editor.onChange = text => {
        if (!multiSelect && text.trim()) this.selected.clear()
      }
    }
    this.editing = !options.length
    if (!options.length) return

    const items = options.map(({ label }, i) => ({ value: String(i), label: clean(label).replace(/\s+/g, " ") }))
    if (this.editor) items.push({ value: "other", label: "Other…" })
    this.list = createPicker(items, 6, {
      truncatePrimary: ({ item }) => {
        const other = item.value === "other"
        const text = other && this.editor?.getExpandedText().trim()
        const checked = other ? Boolean(text) : this.selected.has(Number(item.value))
        const mark = multiSelect ? (checked ? "[x]" : "[ ]") : (checked ? "●" : "○")
        return mark + " " + (text && !this.editing ? clean(text).replace(/\s+/g, " ") : item.label)
      },
    })
    this.list.onSelect = item => {
      this.editing = item.value === "other"
      if (this.editing) return
      const index = Number(item.value)
      const wasSelected = this.selected.has(index)
      if (!multiSelect) {
        this.selected.clear()
        this.editor?.setText("")
      }
      if (wasSelected) this.selected.delete(index)
      else this.selected.add(index)
    }
  }

  answer() {
    const labels = [...this.selected].map(i => this.question.options[i].label)
    const other = this.editor?.getExpandedText().trim()
    if (other) labels.push(other)
    return labels.join(", ")
  }

  handleKey(data: string) {
    const back = matchesKey(data, keys.panelBack)
    const next = matchesKey(data, keys.panelNext)
    if (back || next) {
      if (!this.editing || !this.editor) return back ? -1 : 1
      // leave the editor only when the cursor can't move any farther.
      const { line, col } = this.editor.getCursor()
      const lines = this.editor.getLines()
      if (back && line === 0 && col === 0) return -1
      if (next && line === lines.length - 1 && col === lines[line].length) return 1
    }
    if (this.list && this.editor && matchesKey(data, keys.questionEdit)) {
      this.editing = !this.editing
      if (this.editing) this.list.setSelectedIndex(this.question.options.length)
    } else if (this.editing) {
      this.editor?.handleInput(data)
    } else if (this.list) {
      const item = this.list.getSelectedItem()
      if (item && matchesKey(data, keys.questionToggle)) this.list.onSelect?.(item)
      else this.list.handleInput(data)
    }
    return 0
  }

  handleMouse(event: TuiMouseEvent) {
    return this.list?.handleMouse({ ...event, y: event.y - this.listStart })
  }

  render(width: number, progress: string) {
    const q = this.question
    const heading = color.yellow(progress + clean(q.header)) + "\n" + clean(q.question)
    const lines = [...new Text(heading, 2, 0).render(width)]
    this.listStart = lines.length
    if (this.list) {
      lines.push(...this.list.render(width))
      const current = q.options[Number(this.list.getSelectedItem()?.value)]
      const note = [current?.description, current?.preview].filter(Boolean).join("\n")
      if (note && !this.editing) lines.push(...new Text(color.dim(clean(note)), 2, 0).render(width))
    }
    if (this.editor && this.editing) {
      if (q.placeholder) lines.push(...new Text(color.dim(clean(q.placeholder)), 2, 0).render(width))
      lines.push(...this.editor.render(width))
    }
    return lines
  }
}

export class QuestionForm {
  private fields: Field[]
  private input: AgentPermissionRequest["input"]
  private index = 0

  static from(request: AgentPermissionRequest) {
    const questions = request.input?.questions
    if (!Array.isArray(questions) || !questions.length || !questions.every(q =>
      typeof q?.header === "string" && typeof q.question === "string" &&
      Array.isArray(q.options) && q.options.every((o: unknown) =>
        o && typeof o === "object" && "label" in o && typeof o.label === "string"))) return
    return new QuestionForm(request.input, questions)
  }

  private constructor(input: AgentPermissionRequest["input"], questions: Question[]) {
    this.input = input
    this.fields = questions.map(q => new Field(q))
  }

  get current() { return this.fields[this.index] }

  handleKey(data: string) {
    const step = matchesKey(data, keys.questionBack) ? -1 : this.current.handleKey(data)
    if (this.fields[this.index + step]) this.index += step
  }

  render(width: number) {
    const progress = this.fields.length > 1 ? `${this.index + 1}/${this.fields.length} · ` : ""
    return this.current.render(width, progress)
  }

  act(id: "submit" | "dismiss"): AgentPermissionResponse {
    if (id === "dismiss") {
      if (!this.fields.every(f => f.question.allowEmpty && !f.question.options.length)) {
        return { behavior: "deny", message: "Dismissed by user" }
      }
    } else {
      const missing = this.fields.findIndex(field => !field.question.allowEmpty && !field.answer())
      if (missing !== -1) {
        this.index = missing
        throw new Error("Choose an option or enter an answer.")
      }
    }
    const answers = Object.fromEntries(this.fields.map(field => [field.question.header, field.answer()]))
    return { behavior: "allow", updatedInput: { ...this.input, answers } }
  }
}
