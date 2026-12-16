const formats = ["image/png", "image/jpeg", "image/webp", "image/gif"]
const types = Buffer.from(formats.join(" ")).toString("base64")

// kitty sends osc 5522 replies alongside keystrokes, even over ssh.
export class ImagePaste {
  private id = crypto.randomUUID()
  private chunks: Buffer[] = []
  private mimeType = ""
  private size = 0
  readonly request = `\x1b]5522;type=read:id=${this.id};${types}\x1b\\`

  receive(data: string) {
    const [, header, bytes] = data.replace(/(?:\x1b\\|\x07)$/, "").split(";")
    const fields = new URLSearchParams(header.replaceAll(":", "&"))
    if (fields.get("id") !== this.id) return
    const status = fields.get("status")
    if (status === "OK") return
    if (status === "DONE") {
      if (!this.size) throw new Error("No image on the clipboard")
      return { bytes: Buffer.concat(this.chunks), mimeType: this.mimeType }
    }
    if (status !== "DATA") throw new Error(status || "Invalid clipboard response")

    // kitty may send the same image in multiple formats. take only the first.
    const type = Buffer.from(fields.get("mime") ?? "", "base64").toString()
    if (!formats.includes(type)) return
    this.mimeType ||= type
    if (type !== this.mimeType) return
    const chunk = Buffer.from(bytes ?? "", "base64")
    this.size += chunk.length
    if (this.size > 20 * 1024 * 1024) throw new Error("Image exceeds 20 MiB")
    this.chunks.push(chunk)
  }
}
