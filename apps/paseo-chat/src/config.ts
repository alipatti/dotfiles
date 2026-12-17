import type { KeyId, KeybindingsConfig } from "@earendil-works/pi-tui"

export type Model = { provider: string, model: string, thinkingOptionId?: string }
export const initialModel: Model = { provider: "claude", model: "claude-fable-5-2" }

export const keys = {
  interrupt: "ctrl+c",
  exit: "ctrl+d",
  pasteImage: "ctrl+v",
  queue: "shift+enter",
  toggleTools: "ctrl+o",
  toolOutput: "ctrl+shift+o",
  toggleAgents: "ctrl+s",
  approve: "ctrl+y",
  deny: "ctrl+x",
  panelBack: "left",
  panelNext: "right",
  questionBack: "shift+tab",
  questionEdit: "tab",
  questionToggle: "space",
} satisfies Record<string, KeyId>

export const editorKeys = {
  "tui.input.submit": "ctrl+enter",
  "tui.input.newLine": "enter",
  "tui.input.tab": "tab",
  "tui.select.up": ["up", "ctrl+p", "ctrl+k"],
  "tui.select.down": ["down", "ctrl+n", "ctrl+j"],
  "tui.editor.cursorUp": "up",
  "tui.editor.cursorDown": "down",
} satisfies KeybindingsConfig
