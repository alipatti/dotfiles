import { Container, matchesKey, SelectList, Text, type SelectItem } from "@earendil-works/pi-tui"
import { editorKeys, keys, type Model } from "./config.ts"
import { api } from "./daemon.ts"
import { color } from "./style.ts"
import { selectTheme, ui } from "./ui.ts"

export class ModelPicker extends Container {
  private list?: SelectList
  private cancelLoad = Promise.withResolvers<undefined>()

  private choose(title: string, items: SelectItem[], selected?: string) {
    this.clear()
    this.addChild(new Text(color.gray(title), 2, 0))
    const list = new SelectList(items, 8, selectTheme)
    list.setSelectedIndex(items.findIndex(item => item.value === selected))
    this.list = list
    this.addChild(list)
    ui.requestRender()
    return new Promise<string | undefined>(resolve => {
      list.onCancel = () => resolve(undefined)
      list.onSelect = item => resolve(item.value)
    })
  }

  handleKey(data: string) {
    if (matchesKey(data, keys.interrupt)) {
      this.cancelLoad.resolve(undefined)
      this.list?.onCancel?.()
    } else if (matchesKey(data, editorKeys["tui.input.submit"])) {
      const item = this.list?.getSelectedItem()
      if (item) this.list?.onSelect?.(item)
    } else {
      this.list?.handleInput(data)
    }
    ui.requestRender()
  }

  async pick(current: Model): Promise<Model | undefined> {
    this.addChild(new Text(color.gray("Loading models…"), 2, 0))
    const snapshot = await Promise.race([
      api.providers.waitForReady({ cwd: process.cwd() }), this.cancelLoad.promise,
    ])
    if (!snapshot) return
    const providers = snapshot.entries.flatMap(entry => {
      if (!entry.enabled || entry.status !== "ready") return []
      const models = entry.models?.filter(model => model.isSelectable !== false)
      return models?.length ? [{ ...entry, models }] : []
    })
    if (!providers.length) throw new Error("No models available in Paseo")
    const name = await this.choose("Provider", providers.map(p => ({
      value: p.provider, label: p.label || p.provider,
    })), current.provider)
    const selected = providers.find(p => p.provider === name)
    if (!selected) return
    const { models, provider } = selected
    const modelId = await this.choose("Model · " + provider, models.map(m => ({
      value: m.id, label: m.label, description: m.description,
    })), current.provider === provider ? current.model : models.find(m => m.isDefault)?.id)
    const model = models.find(m => m.id === modelId)
    if (!model) return
    const result: Model = { provider, model: model.id }
    const efforts = model.thinkingOptions
    if (efforts?.length) {
      const same = current.provider === provider && current.model === model.id
      const effort = await this.choose("Reasoning effort · " + model.label, efforts.map(e => ({
        value: e.id, label: e.label, description: e.description,
      })), (same ? current.thinkingOptionId : undefined) ?? model.defaultThinkingOptionId ?? efforts.find(e => e.isDefault)?.id)
      if (!effort) return
      result.thinkingOptionId = effort
    }
    return result
  }
}
