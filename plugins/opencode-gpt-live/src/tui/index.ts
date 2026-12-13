import type { Plugin as PluginNamespace } from "@opencode/plugin/tui"

import { VoiceController } from "./controller"
import { Frames, footerBadge, useCore, voiceAura, voiceStrip, type Core } from "./ui"

type Context = PluginNamespace.Context

/** Actions that can have a keyboard shortcut, set with the `keybinds` plugin option. */
type KeyAction = "toggle" | "stop" | "mute"
/** A key ("ctrl+y"), alternatives ("ctrl+y,f9" or ["ctrl+y", "f9"]), or false / "none" for no key. */
type KeyOption = string | readonly string[] | false

const DEFAULT_KEYS: Record<KeyAction, KeyOption> = {
  // Mute is the in-call reflex, so it gets the single chord; starting a call is deliberate
  // (usually /voice) and follows OpenCode's leader pattern (v for voice).
  toggle: "<leader>v",
  mute: "ctrl+y",
  stop: false,
}

export function resolveKey(value: unknown, fallback: KeyOption): false | string {
  const chosen = value === undefined ? fallback : value
  if (chosen === false || chosen === null || chosen === "none" || chosen === "") return false
  if (Array.isArray(chosen)) {
    const keys = chosen.filter((item): item is string => typeof item === "string" && item.trim() !== "")
    return keys.length ? keys.join(",") : false
  }
  return typeof chosen === "string" ? chosen : resolveKey(undefined, fallback)
}

/** Builds the terminal plugin; `core` must be imported by the entry file (see tui.ts). */
export function createTuiPlugin(module: Core): PluginNamespace.Definition {
  useCore(module)
  return {
    id: "opencode-gpt-live.tui",
    setup(context: Context) {
      const options = context.options as {
        duck?: boolean
        keybinds?: Partial<Record<KeyAction, KeyOption>>
      }
      const key = (action: KeyAction) => resolveKey(options.keybinds?.[action], DEFAULT_KEYS[action])
      const voice = new VoiceController(context, {
        // Other apps' audio is turned down during calls and restored afterwards.
        duck: options.duck !== false,
      })
      const frames = new Frames(voice)

      const currentSession = () => {
        const route = context.ui.router.current()
        return route.type === "session" ? route.sessionID : undefined
      }

      // With no session open (e.g. on the home screen), a call starts in a new session.
      const openNewSession = async () => {
        try {
          const location = context.location ?? context.data.location.default()
          const created = await context.client.session.create({ location })
          context.ui.router.navigate({ type: "session", sessionID: created.id })
          return created.id
        } catch (error) {
          context.ui.toast.show({
            title: "GPT-Live",
            message: `Could not start a new session: ${error instanceof Error ? error.message : String(error)}`,
            variant: "error",
          })
          return undefined
        }
      }

      const start = async () => {
        const sessionID = currentSession() ?? (await openNewSession())
        if (!sessionID) return
        await voice.start(sessionID)
      }

      const toggle = () => (voice.active ? voice.stop() : start())

      const disposers = [
        context.ui.slot({
          append: "app",
          render: () => {
            context.keymap.layer(() => ({
              mode: "global",
              commands: [
                {
                  id: "gptlive.toggle",
                  title: "Voice call: start or end (GPT-Live)",
                  description: "Talk to OpenCode with GPT-Live using your ChatGPT subscription",
                  group: "Voice",
                  bind: key("toggle"),
                  palette: true,
                  suggested: true,
                  slash: { name: "voice" },
                  run: () => toggle(),
                },
                {
                  id: "gptlive.stop",
                  title: "Voice call: end",
                  group: "Voice",
                  bind: key("stop"),
                  palette: true,
                  slash: { name: "voice-stop", aliases: ["hangup"] },
                  run: () => voice.stop(),
                },
                {
                  id: "gptlive.mute",
                  title: "Voice call: mute or unmute microphone",
                  group: "Voice",
                  bind: key("mute"),
                  palette: true,
                  slash: { name: "voice-mute" },
                  run: () => voice.toggleMute(),
                },
              ],
            }))
            return null
          },
        }),
        context.ui.slot({
          append: "session.composer.top",
          render: (input) => frames.mount(voiceStrip(context, voice, () => input.sessionID)),
        }),
        context.ui.slot({
          prepend: "sidebar.content",
          render: (input) =>
            frames.mount(voiceAura(context, voice, () => voice.owns(input.sessionID), "gptlive-aura-sidebar")),
        }),
        context.ui.slot({
          append: "prompt.footer.status",
          render: () => frames.mount(footerBadge(context, voice)),
        }),
        context.ui.slot({
          append: "home.footer.status",
          render: () => frames.mount(footerBadge(context, voice)),
        }),
      ]

      // Developer switch for unattended UI tests: start a call once a session is open.
      let autostart: ReturnType<typeof setInterval> | undefined
      if (process.env.GPT_LIVE_AUTOSTART) {
        autostart = setInterval(() => {
          if (!currentSession()) return
          clearInterval(autostart)
          autostart = undefined
          void start()
        }, 500)
      }

      return async () => {
        if (autostart) clearInterval(autostart)
        for (const dispose of disposers) dispose()
        await voice.dispose()
        frames.dispose()
      }
    },
  }
}
