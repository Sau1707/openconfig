import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin/tui"
import * as core from "@opentui/core"
import { createSignal, onCleanup } from "solid-js"
import { parseMessage, type Status } from "./src/dictation/session.ts"
import { setupVoice } from "./src/tui/index.ts"

function Spinner() {
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
  const [frame, setFrame] = createSignal(0)
  const timer = setInterval(() => setFrame((i) => (i + 1) % frames.length), 90)
  onCleanup(() => clearInterval(timer))
  return <>{`[ ${frames[frame()]} ]`}</>
}

export default Plugin.define({
  id: "openconfig.tui",
  setup(ctx) {
    const [status, setStatus] = createSignal<Status>("idle")
    const [transcript, setTranscript] = createSignal("")
    let process: ChildProcessWithoutNullStreams | undefined
    const voice = setupVoice(ctx, core, () => !!process)
    let disposed = false
    let generation = 0
    let editor = ctx.renderer.currentFocusedEditor
    const routeKey = () => JSON.stringify(ctx.ui.router.current())
    let originKey = ""
    let submitCheck: ReturnType<typeof setTimeout> | undefined

    function toast(message: string, variant: "info" | "error" = "info") {
      if (!disposed) ctx.ui.toast.show({ title: "Dictation", message, variant })
    }

    function insert() {
      if (!transcript()) return
      const target = editor && !editor.isDestroyed ? editor : ctx.renderer.currentFocusedEditor
      if (routeKey() !== originKey || !target) {
        toast("Return to the original prompt to insert the transcript.")
        return
      }
      target.focus()
      ctx.renderer.keyInput.processPaste(new TextEncoder().encode(transcript()))
      setTranscript("")
    }

    function cancel() {
      clearTimeout(submitCheck)
      submitCheck = undefined
      generation++
      const child = process
      setStatus("idle")
      setTranscript("")
      if (!child) return
      child.stdin.write("cancel\n")
      child.kill("SIGTERM")
      const timer = setTimeout(() => child.kill("SIGKILL"), 6000)
      timer.unref()
      child.once("close", () => clearTimeout(timer))
    }

    function onKey(key: core.KeyEvent) {
      if (key.name !== "return" && key.name !== "enter") return
      if (key.shift || key.ctrl || key.meta || key.option || key.super) return
      if (status() === "idle" || !editor || editor !== ctx.renderer.currentFocusedEditor) return
      if (routeKey() !== originKey || editor.isDestroyed || !editor.plainText.trim()) return
      const prompt = editor
      const current = generation
      const deadline = Date.now() + 1000
      function check() {
        submitCheck = undefined
        if (current !== generation || disposed) return
        if (prompt.isDestroyed || !prompt.plainText || routeKey() !== originKey) return cancel()
        if (Date.now() < deadline) submitCheck = setTimeout(check, 25)
      }
      clearTimeout(submitCheck)
      submitCheck = setTimeout(check, 0)
    }

    ctx.renderer.keyInput.prependListener("keypress", onKey)

    function toggle() {
      if (status() === "recording") {
        process?.stdin.write("stop\n")
        setStatus("transcribing")
        return
      }
      if (status() !== "idle" || process) return
      if (transcript()) return insert()
      if (voice.active) return toast("End the voice call before dictating.")
      editor = ctx.renderer.currentFocusedEditor
      if (!editor) return toast("Focus the prompt before starting dictation.")
      const origin = ctx.ui.router.current()
      if (origin.type !== "home" && origin.type !== "session") return
      originKey = routeKey()
      const current = ++generation
      setStatus("loading")
      const child = spawn(
        typeof ctx.options.bun === "string" ? ctx.options.bun : "bun",
        [fileURLToPath(new URL("./src/dictation/helper.ts", import.meta.url))],
        { stdio: ["pipe", "pipe", "pipe"] },
      )
      process = child
      let completed = false
      let stderr = ""
      const active = () => !disposed && current === generation
      const lines = createInterface({ input: child.stdout })
      child.stdin.on("error", () => {})
      child.stderr.on("data", (chunk) => {
        stderr = (stderr + chunk.toString()).slice(-4000)
      })
      lines.on("line", (line) => {
        if (!active()) return
        try {
          const message = parseMessage(line)
          if (message.type === "recording") setStatus("recording")
          if (message.type === "transcribing") setStatus("transcribing")
          if (message.type === "error") {
            completed = true
            toast(message.message, "error")
          }
          if (message.type === "transcript") {
            if (submitCheck && (editor?.isDestroyed || !editor?.plainText || routeKey() !== originKey)) return cancel()
            completed = true
            setTranscript((text) => text + message.text)
            if (!message.text) toast("No speech detected.")
            else if (ctx.renderer.currentFocusedEditor === editor && routeKey() === originKey) insert()
          }
        } catch (error) {
          completed = true
          toast(error instanceof Error ? error.message : String(error), "error")
          cancel()
        }
      })
      child.once("error", (error) => {
        if (!active()) return
        completed = true
        toast(error.message, "error")
      })
      child.once("close", (code) => {
        lines.close()
        if (process === child) process = undefined
        if (!active()) return
        clearTimeout(submitCheck)
        submitCheck = undefined
        setStatus("idle")
        if (!completed || code === null) toast(stderr.trim() || "Dictation helper exited unexpectedly.", "error")
        if (transcript()) toast("Transcript ready. Return to the original prompt and choose Insert.")
      })
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "opencode-dicated.toggle",
          title: "Dictation: record / stop / insert",
          group: "Dictation",
          palette: true,
          slash: { name: "dictate" },
          bind: typeof ctx.options.shortcut === "string" ? ctx.options.shortcut : "ctrl+alt+d",
          run: toggle,
        },
        {
          id: "opencode-dicated.cancel",
          title: "Dictation: cancel / discard",
          group: "Dictation",
          palette: true,
          slash: { name: "dictate-cancel" },
          run: cancel,
        },
      ],
      bindings: ["opencode-dicated.toggle"],
    }))
    const removeMicrophone = ctx.ui.slot({
      append: "prompt.footer.status",
      render: () => (
        <text fg={ctx.theme.text.base} onMouseDown={toggle}>
          {status() === "loading" || status() === "transcribing" ? (
            <Spinner />
          ) : status() === "recording" ? (
            "[ ■ ]"
          ) : transcript() ? (
            "[Insert transcript]"
          ) : (
            "[ 🎙︎ ]"
          )}
        </text>
      ),
    })
    return () => {
      disposed = true
      removeMicrophone()
      ctx.renderer.keyInput.off("keypress", onKey)
      cancel()
      return voice.dispose()
    }
  },
})
