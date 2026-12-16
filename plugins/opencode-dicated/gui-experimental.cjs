const { Command, Ipc, Plugin, Style } = require("@opencode/plugin/gui")
const { Schema } = require("effect")
const { createEffect, createSignal } = require("solid-js")
const { spawn } = require("node:child_process")
const { join } = require("node:path")
const { createInterface } = require("node:readline")

const Dictation = Ipc.define({
  id: "opencode-dicated",
  methods: { record: { output: Schema.String }, stop: {} },
  events: { status: Schema.String },
})

/** Run the local helper in Desktop's main process, with one microphone owner. */
function main(ctx) {
  let active
  const provider = ctx.provide(Dictation, {
    stop(_, caller) {
      if (active?.window === caller.window) active.child.stdin.write("stop\n")
    },
    async record(_, { window, signal }) {
      const { data } = await ctx.client.plugin.list(undefined, { signal })
      const source = data.find(plugin => plugin.id === ctx.id)?.source
      if (source?.type !== "local") throw new Error("Install dictation as a local plugin.")
      signal.throwIfAborted()
      if (active) throw new Error("Dictation is already in progress.")

      const bun = typeof ctx.options.bun === "string" ? ctx.options.bun : "bun"
      const child = spawn(bun, [join(source.path, "helper.ts")])
      active = { window, child }
      const lines = createInterface({ input: child.stdout })
      let text
      let failure
      let stderr = ""
      let timer
      const cancel = () => {
        child.stdin.end("cancel\n")
        child.kill("SIGTERM")
        timer = setTimeout(() => child.kill("SIGKILL"), 6000)
      }
      signal.addEventListener("abort", cancel, { once: true })
      child.stdin.on("error", () => {})
      child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4000) })
      child.once("error", error => { failure = error })
      lines.on("line", line => {
        if (signal.aborted || failure) return
        try {
          const message = JSON.parse(line)
          if (message.type === "recording" || message.type === "transcribing")
            provider.emit("status", message.type, window)
          else if (message.type === "transcript" && typeof message.text === "string") text = message.text
          else throw new Error(message.message || "Invalid dictation helper response")
        } catch (error) {
          failure = error
          child.stdin.end("cancel\n")
        }
      })
      await new Promise(resolve => child.once("close", resolve))
      clearTimeout(timer)
      signal.removeEventListener("abort", cancel)
      lines.close()
      active = undefined
      signal.throwIfAborted()
      if (failure) throw failure
      if (text === undefined) throw new Error(stderr.trim() || "Dictation helper exited unexpectedly.")
      return text
    },
  })
}

/** Drafts do not expose a session composer. Keep the exact editor as their identity. */
function draftEditor() {
  return [...document.querySelectorAll('[data-component="composer-editor"]')]
    .find(editor => editor.isContentEditable && editor.checkVisibility())
}

/** Desktop 2.5 exposes composer pills only in sessions, but shares this toolbar with drafts. */
function mountMicrophone(status, toggle) {
  const toolbar = '[data-slot="composer-actions"]'
  const selector = "button[data-dictation]"
  const labels = {
    idle: "Record dictation", loading: "Loading dictation…", recording: "Stop recording",
    transcribing: "Transcribing…", ready: "Insert transcript",
  }
  function update(button) {
    const state = status()
    button.dataset.dictation = state
    button.title = labels[state]
    button.setAttribute("aria-label", labels[state])
    button.disabled = state === "loading" || state === "transcribing"
  }
  function mount(actions) {
    if (actions.querySelector(selector)) return
    const button = document.createElement("button")
    button.type = "button"
    button.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
      <g><rect x="7" y="2" width="6" height="10" rx="3"/><path d="M4 9a6 6 0 0 0 12 0M10 15v3M7 18h6"/></g>
      <rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>
    </svg>`
    button.onmousedown = event => event.preventDefault()
    button.onclick = toggle
    update(button)
    actions.prepend(button)
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue
        if (node.matches(toolbar)) mount(node)
        else node.querySelectorAll(toolbar).forEach(mount)
      }
    }
  })
  document.querySelectorAll(toolbar).forEach(mount)
  observer.observe(document.body, { childList: true, subtree: true })
  createEffect(() => {
    status()
    document.querySelectorAll(selector).forEach(update)
  })
  return () => {
    observer.disconnect()
    document.querySelectorAll(selector).forEach(button => button.remove())
  }
}

/** Keep the transcript in its originating window until inserted or discarded. */
function setup(ctx) {
  if (ctx.app.platform !== "desktop") return
  const recorder = ctx.main(Dictation)
  const [status, setStatus] = createSignal("idle")
  let controller
  let origin
  let text
  let toast

  function cancel() {
    controller?.abort()
    controller = undefined
    text = undefined
    origin = undefined
    setStatus("idle")
    toast?.dismiss()
  }

  function show(title, actions) {
    toast?.dismiss()
    toast = ctx.toast.show({ title, persistent: true, actions: [...actions, { label: "Cancel", run: cancel }] })
  }

  function insert() {
    const composer = ctx.screen.current()?.composer
    if (composer && ctx.sessions.current()?.key === origin) {
      composer.focus()
      composer.insert(text)
    } else if (!composer && origin === draftEditor() && origin) {
      origin.focus()
      if (!document.execCommand("insertText", false, text)) return false
    } else return false
    cancel()
    return true
  }

  function error(reason) {
    cancel()
    ctx.toast.show({ variant: "error", title: "Dictation failed", description: String(reason) })
  }

  recorder.on("status", value => {
    if (!controller) return
    setStatus(value)
    if (value === "recording") show("Recording", [{ label: "Stop", run: toggle }])
    else show("Transcribing…", [])
  })

  async function toggle() {
    if (status() === "recording") {
      setStatus("transcribing")
      show("Transcribing…", [])
      const current = controller
      try {
        await recorder.stop()
      } catch (reason) {
        if (controller === current) error(reason)
      }
      return
    }
    if (controller) return
    if (text) {
      if (!insert()) show("Return to the original prompt to insert the transcript.", [])
      return
    }
    origin = ctx.sessions.current()?.key ?? draftEditor()
    if (!origin) {
      ctx.toast.show({ title: "Open a prompt to start dictation." })
      return
    }
    controller = new AbortController()
    const { signal } = controller
    setStatus("loading")
    show("Loading dictation…", [])
    try {
      const result = await recorder.record({ signal })
      if (signal.aborted) return
      controller = undefined
      if (!result) {
        cancel()
        ctx.toast.show({ title: "No speech detected." })
        return
      }
      text = result
      if (document.hasFocus() && insert()) return
      setStatus("ready")
      show("Transcript ready", [{ label: "Insert", run: toggle }])
    } catch (reason) {
      if (!signal.aborted) error(reason)
    }
  }

  ctx.add(Command, {
    id: "toggle", title: "Dictation: record / stop / insert", editable: true,
    bind: typeof ctx.options.shortcut === "string" ? ctx.options.shortcut : "ctrl+alt+d",
    slash: { name: "dictate" }, run: toggle,
  })
  ctx.add(Command, () => ({
    id: "cancel", title: "Dictation: cancel / discard", enabled: status() !== "idle",
    slash: { name: "dictate-cancel" }, run: cancel,
  }))
  ctx.add(Style, `
    button[data-dictation] {
      display: grid; place-items: center; width: 28px; height: 28px;
      margin-inline-end: 4px; border-radius: 6px; color: var(--text-base); cursor: pointer;
    }
    button[data-dictation]:hover { background: var(--surface-base-hover); }
    button[data-dictation]:disabled { opacity: .5; cursor: wait; }
    button[data-dictation="recording"] { color: var(--text-critical, #ef4444); }
    button[data-dictation="recording"] g,
    button[data-dictation]:not([data-dictation="recording"]) svg > rect { display: none; }
  `)
  const unmount = mountMicrophone(status, toggle)
  return () => {
    unmount()
    cancel()
  }
}

exports.default = Plugin.define({ main, setup })
