import { Container, matchesKey, type SelectList, Text, type SelectItem } from "@earendil-works/pi-tui"
import { editorKeys, keys, type Model } from "./config.ts"
import { api } from "./daemon.ts"
import { color } from "./style.ts"
import { createPicker, ui } from "./ui.ts"

async function availableProviders() {
  const snapshot = await api.providers.waitForReady({ cwd: process.cwd() })
  const providers = snapshot.entries.flatMap(entry => {
    if (!entry.enabled || entry.status !== "ready") return []
    const models = entry.models?.filter(model => model.isSelectable !== false)
    return models?.length ? [{ ...entry, models }] : []
  })
  if (!providers.length) throw new Error("No models available in Paseo")
  return providers
}

export async function availableModels() {
  return (await availableProviders()).flatMap(({ provider, models }) =>
    models.map(({ id }) => ({ provider, model: id })))
}

export class ModelPicker extends Container {
  private panels: { title: string, list: SelectList }[] = []
  private index = 0
  private result = Promise.withResolvers<Model | undefined>()
  private cancelLoad = Promise.withResolvers<undefined>()

  private addPanel(title: string, items: SelectItem[], selected?: string, next?: (value: string) => void) {
    const list = createPicker(items, 8)
    list.setSelectedIndex(items.findIndex(item => item.value === selected))
    list.onCancel = () => this.result.resolve(undefined)
    list.onSelect = () => {
      if (this.index === this.panels.length - 1) this.submit()
      else this.show(this.index + 1)
    }
    const depth = this.panels.push({ title, list })
    if (!next) return
    // keep later panels until their parent selection changes.
    list.onSelectionChange = item => {
      this.panels.length = depth
      next(item.value)
    }
    const item = list.getSelectedItem()
    if (item) next(item.value)
  }

  private show(index: number) {
    const panel = this.panels[index]
    if (!panel) return
    this.index = index
    this.clear()
    this.addChild(new Text(color.gray(panel.title), 2, 0))
    this.addChild(panel.list)
    ui.requestRender()
  }

  private submit() {
    const [provider, model, thinkingOptionId] = this.panels.map(panel => panel.list.getSelectedItem()?.value)
    if (!provider || !model) return
    const choice: Model = { provider, model }
    if (thinkingOptionId) choice.thinkingOptionId = thinkingOptionId
    this.result.resolve(choice)
  }

  handleKey(data: string) {
    if (matchesKey(data, keys.interrupt)) {
      this.cancelLoad.resolve(undefined)
      this.result.resolve(undefined)
    } else if (matchesKey(data, keys.panelBack)) this.show(this.index - 1)
    else if (matchesKey(data, keys.panelNext)) this.show(this.index + 1)
    else if (matchesKey(data, editorKeys["tui.input.submit"])) this.submit()
    else this.panels[this.index]?.list.handleInput(data)
    ui.requestRender()
  }

  async pick(current: Model): Promise<Model | undefined> {
    this.addChild(new Text(color.gray("Loading models…"), 2, 0))
    const providers = await Promise.race([availableProviders(), this.cancelLoad.promise])
    if (!providers) return
    const items = providers.map(p => ({ value: p.provider, label: p.label || p.provider }))
    this.addPanel("Provider", items, current.provider, name => {
      const selected = providers.find(p => p.provider === name)
      if (!selected) return
      const { models, provider } = selected
      const choices = models.map(m => ({ value: m.id, label: m.label, description: m.description }))
      const initial = current.provider === provider ? current.model : models.find(m => m.isDefault)?.id
      this.addPanel("Model · " + provider, choices, initial, id => {
        const model = models.find(m => m.id === id)
        const efforts = model?.thinkingOptions
        if (!model || !efforts?.length) return
        const same = current.provider === provider && current.model === model.id
        const effort = (same ? current.thinkingOptionId : undefined)
          ?? model.defaultThinkingOptionId ?? efforts.find(e => e.isDefault)?.id
        this.addPanel("Reasoning effort · " + model.label, efforts.map(e => ({
          value: e.id, label: e.label, description: e.description,
        })), effort)
      })
    })
    this.show(0)
    return this.result.promise
  }
}
