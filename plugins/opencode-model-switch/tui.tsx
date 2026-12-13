import { Plugin } from "@opencode/plugin/tui"
import { getOwner } from "solid-js"

type Model = { providerID: string; modelID: string }
type ModelPicker = {
  available(model: Model): boolean
  set(model: Model, options: { recent: boolean }): void
}

// OpenCode 2.5.1 exposes only variant.set publicly. Use the prompt's own model picker.
function promptPicker() {
  const context = getOwner()?.context ?? {}
  for (const key of Object.getOwnPropertySymbols(context)) {
    const picker = (context[key] as { model?: ModelPicker } | undefined)?.model
    if (typeof picker?.set === "function" && typeof picker.available === "function") return picker
  }
}

export default Plugin.define({
  id: "opencode-model-switch",
  setup(ctx) {
    return ctx.ui.slot({
      append: "prompt.footer.status",
      render() {
        const picker = promptPicker()

        function select(modelID: string) {
          const model = { providerID: "openai", modelID }
          if (!picker) {
            ctx.keymap.dispatch("model.list")
            return
          }
          if (!picker.available(model)) {
            ctx.ui.toast.show({ message: `${modelID} is unavailable`, variant: "warning" })
            return
          }
          picker.set(model, { recent: true })
        }

        ctx.keymap.layer(() => ({
          mode: "global",
          priority: 10,
          commands: [{
            id: "opencode-model-switch.toggle",
            title: "Toggle low/high model",
            bind: "tab",
            run() {
              const current = ctx.ui.model.current()
              select(current?.providerID === "openai" && current.modelID === "gpt-6.1-sol"
                ? "gpt-6.3-astra" : "gpt-6.1-sol")
            },
          }],
          bindings: ["opencode-model-switch.toggle"],
        }))

        function button(label: string, modelID: string) {
          const model = { providerID: "openai", modelID }
          const active = () => {
            const current = ctx.ui.model.current()
            return current?.providerID === model.providerID && current.modelID === modelID
          }
          return (
            <text fg={active() ? ctx.theme.text.base : ctx.theme.text.muted} onMouseDown={() => select(modelID)}>
              {`[${label}]`}
            </text>
          )
        }

        return (
          <box flexDirection="row" gap={1} flexShrink={0}>
            {button("low", "gpt-6.1-sol")}
            {button("high", "gpt-6.3-astra")}
          </box>
        )
      },
    })
  },
})
