import type { KeyId, KeybindingsConfig } from "@earendil-works/pi-tui"

export const provider = "codex/gpt-6.3-astra"

export const keys = {
  interrupt: "ctrl+c",
  exit: "ctrl+d",
  toggleTools: "ctrl+o",
  approve: "ctrl+y",
  deny: "ctrl+n",
} satisfies Record<string, KeyId>

export const editorKeys = {
  "tui.input.submit": "ctrl+enter",
  "tui.input.newLine": "enter",
  "tui.editor.cursorUp": "up",
  "tui.editor.cursorDown": "down",
} satisfies KeybindingsConfig
