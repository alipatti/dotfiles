import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { createHostClient } from "@getpaseo/client/node"
import { createPaseoApi } from "@getpaseo/client"

export const daemon = createHostClient("127.0.0.1:6767", {
  clientId: crypto.randomUUID(),
  localCredential: () => readFileSync(`${homedir()}/.paseo/local-credential`, "utf8").trim(),
  reconnect: { enabled: false },
})
export const api = createPaseoApi(daemon)
