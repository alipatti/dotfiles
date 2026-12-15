import type { KeyId, KeybindingsConfig } from "@earendil-works/pi-tui"

export type Model = { provider: string, model: string, thinkingOptionId?: string }
export const initialModel: Model = { provider: "codex", model: "gpt-6.3-astra" }

export const keys = {
  interrupt: "ctrl+c",
  exit: "ctrl+d",
  pasteImage: "ctrl+v",
  toggleTools: "ctrl+o",
  approve: "ctrl+y",
  deny: "ctrl+n",
  questionBack: "shift+tab",
  questionEdit: "tab",
  questionToggle: "space",
} satisfies Record<string, KeyId>

export const editorKeys = {
  "tui.input.submit": "ctrl+enter",
  "tui.input.newLine": "enter",
  "tui.input.tab": "tab",
  "tui.editor.cursorUp": "up",
  "tui.editor.cursorDown": "down",
} satisfies KeybindingsConfig
