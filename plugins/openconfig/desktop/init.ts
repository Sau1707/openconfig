import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { parseMessage, type Status } from "./protocol"

export default plugin.defineWindow((ctx) => {
  const { App, Composer, Process, Store, Tabs, Toast } = ctx.services
  const status = Store.Memory<Status>("dictation", "idle")
  status.Set("idle")
  let child: ProcessHandle | undefined
  let origin: string

  function target() {
    const route = App.Route()
    return JSON.stringify([
      route.server,
      route.kind,
      route.sessionId,
      Composer.Directory(),
      Tabs.List().find((t) => t.active)?.id,
    ])
  }

  function cancel() {
    if (!child) return
    child.Write("cancel\n", true)
    child = undefined
    status.Set("idle")
  }

  App.RouteChanged.Connect(() => {
    if (child && (!Composer.Active() || target() !== origin)) cancel()
  })
  Composer.Submitted.Connect(cancel)
  task.signal.addEventListener("abort", cancel)

  function toggle() {
    if (child) {
      if (status.Get() === "recording" && child.Write("stop\n")) status.Set("transcribing")
      else cancel()
      return
    }
    origin = target()
    const recorder = Process.Spawn({
      program: "/bin/sh",
      args: ["-c", 'exec bun "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/openconfig/src/dictation/helper.ts"'],
      keepStdin: true,
    })
    child = recorder
    status.Set("loading")
    let received = false
    let spoken = false
    let pending = ""
    let failure = ""
    recorder.Output.Connect((stream, chunk) => {
      if (child !== recorder || stream !== "stdout") return
      const lines = (pending + chunk).split("\n")
      pending = lines.pop() ?? ""
      if (pending.trimEnd().endsWith("}")) {
        lines.push(pending)
        pending = ""
      }
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const message = parseMessage(line)
          if (message.type === "error") failure = message.message
          else if (message.type === "transcript") {
            if (!Composer.Active() || target() !== origin) return cancel()
            received = true
            if (!message.text) continue
            spoken = true
            Composer.InsertText(message.text)
          } else status.Set(message.type)
        } catch {
          failure = "Invalid dictation response"
          recorder.Write("cancel\n", true)
        }
      }
    })
    recorder.Exited.Connect((exit) => {
      if (child !== recorder) return
      child = undefined
      status.Set("idle")
      if (failure || exit.code !== 0 || !received || pending.trim()) {
        Toast.Error(
          "Dictation failed",
          failure || exit.error || "Check that Bun and the dictation helper are installed.",
        )
      } else if (!spoken) {
        Toast.Info("No speech detected")
      }
    })
  }

  ctx.AddSlot({
    id: "microphone",
    at: "composer.toolbar",
    render() {
      const state = status.Get()
      const recording = state === "recording"
      const label = recording ? "Stop recording" : "Dictate"
      // Outgrow Desktop's flexible spacer between plugin controls and Send.
      return ui.row({ grow: 10000, minW: 28, justify: "end" }, [
        state === "loading" || state === "transcribing"
          ? ui.row(
              {
                w: 28,
                h: 28,
                center: true,
                role: "button",
                label: "Cancel dictation",
                help: "Cancel dictation",
                focusable: true,
                onPress: cancel,
              },
              [ui.loader({ size: 16 })],
            )
          : ui.iconButton({ icon: recording ? "stop" : "microphone", label, help: label, onPress: toggle }),
      ])
    },
  })
})
