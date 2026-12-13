import type { Plugin } from "@opencode/plugin/tui"
/**
 * Voice UI built from OpenTUI renderables on OpenCode's renderer. Views are plain objects
 * redrawn by a frame clock; nothing here depends on OpenCode's Solid runtime.
 */
import type { RGBA, Renderable } from "@opentui/core"

import { AuraCanvas, type AuraPalette, type Rgb } from "./aura"
import type { VoiceController } from "./controller"
import { type Core, useCore as provideCore } from "./core"
import { debug, fallbackSurface, pickSurface, type Surface } from "./surface"
import { duration, pulse, shimmer, spinner } from "./visuals"

type Context = Plugin.Context
type Theme = Context["theme"]

/**
 * OpenCode maps `@opentui/core` to its own runtime copy only for imports in the plugin's
 * entry file. The entry passes the module in, so every renderable here belongs to the host.
 */
export type { Core }
let core: Core

export function useCore(module: Core) {
  core = module
  provideCore(module)
}
type Chunk = { __isChunk: true; text: string; fg?: RGBA; bg?: RGBA; attributes?: number }

function chunk(text: string, fg?: RGBA, options: { bg?: RGBA; bold?: boolean } = {}): Chunk {
  return {
    __isChunk: true,
    text,
    ...(fg ? { fg } : {}),
    ...(options.bg ? { bg: options.bg } : {}),
    ...(options.bold ? { attributes: core.TextAttributes.BOLD } : {}),
  }
}

function styled(chunks: Chunk[]) {
  return new core.StyledText(chunks as never)
}

function width(chunks: readonly Chunk[]) {
  return chunks.reduce((sum, item) => sum + [...item.text].length, 0)
}

export function mix(a: RGBA, b: RGBA, t: number) {
  const [ar, ag, ab] = a.toInts()
  const [br, bg, bb] = b.toInts()
  const k = Math.min(1, Math.max(0, t))
  return core.RGBA.fromInts(
    Math.round(ar + (br - ar) * k),
    Math.round(ag + (bg - ag) * k),
    Math.round(ab + (bb - ab) * k),
    255,
  )
}

type HueName = keyof Theme["hue"]
type HueStep = keyof Theme["hue"][HueName]

function palette(theme: Theme) {
  const bg = theme.background.base
  // Some themes define only part of the hue set (OpenCode 2.0.16's "system" theme has no
  // cyan, blue, purple, green or yellow), so each color falls back to the nearest one present.
  const hues = theme.hue as Partial<Theme["hue"]>
  const pick = (step: HueStep, ...names: HueName[]) => {
    for (const name of names) {
      const color = hues[name]?.[step]
      if (color) return color
    }
    return theme.text.base
  }
  return {
    bg,
    text: theme.text.base,
    muted: theme.text.muted,
    mic: [
      pick(300, "cyan", "interactive", "accent"),
      pick(500, "cyan", "interactive", "accent"),
      pick(400, "blue", "interactive", "accent"),
    ] as const,
    speaker: [pick(300, "purple", "accent"), pick(500, "purple", "accent"), pick(500, "accent")] as const,
    live: pick(500, "green", "interactive", "accent"),
    warn: pick(500, "yellow", "orange", "accent"),
    error: pick(500, "red", "orange", "accent"),
    accent: pick(500, "accent"),
    dim: mix(theme.text.muted, bg, 0.45),
  }
}

type Palette = ReturnType<typeof palette>

function shimmerChunks(text: string, time: number, color: RGBA, glow: RGBA): Chunk[] {
  const letters = [...text]
  const light = shimmer(letters.length, time)
  return letters.map((char, index) => chunk(char, mix(color, glow, light[index])))
}

/** Pads between left and right content so the row spans `total` cells. */
function row(left: Chunk[], right: Chunk[], total: number) {
  const gap = total - width(left) - width(right)
  if (gap < 1) return left
  return [...left, chunk(" ".repeat(gap)), ...right]
}

export interface View {
  readonly root: Renderable
  update(now: number): void
  /** True while the view needs frame-by-frame redraws. */
  animating(now: number): boolean
  /** Preferred frame interval in milliseconds while animating (default 33). */
  interval?(): number
  /** Hides anything drawn outside the renderable tree (e.g. herdr image layers). */
  suspend?(): void
  /** Releases resources outside the renderable tree. */
  dispose?(): void
}

/** The main-UI call strip above the prompt: status and activity. The aura lives on the side. */
export function voiceStrip(context: Context, voice: VoiceController, sessionID: () => string | undefined): View {
  const renderer = context.renderer
  const root = new core.BoxRenderable(renderer, {
    flexDirection: "column",
    paddingLeft: 1,
    paddingRight: 1,
    flexShrink: 0,
  })
  // Single-line rows get an explicit height so they never collapse onto each other.
  const line = () => new core.TextRenderable(renderer, { content: "", wrapMode: "none", height: 1, flexShrink: 0 })
  const header = line()
  const activity = line()
  root.add(header)
  root.add(activity)
  root.visible = false

  const shortcut = (id: string, fallback: string) => context.keymap.shortcuts(id)[0] ?? fallback

  return {
    root,
    animating: () => voice.owns(sessionID()),
    update(now) {
      const show = voice.owns(sessionID())
      if (root.visible !== show) root.visible = show
      if (!show) return
      const state = voice.state
      const p = palette(context.theme)
      const total = Math.max(24, (root.width || renderer.width) - 2)

      // Status line.
      const status =
        state.phase === "connecting"
          ? { label: "CONNECTING", fg: p.warn, dot: spinner(now) }
          : state.phase === "closing"
            ? { label: "ENDING", fg: p.muted, dot: "◌" }
            : state.muted
              ? { label: "MUTED", fg: p.error, dot: "⊘" }
              : { label: "LIVE", fg: p.live, dot: "●" }
      const left: Chunk[] = [
        chunk(
          `${status.dot} `,
          mix(status.fg, p.bg, state.phase === "live" && !state.muted ? 0.35 * (1 - pulse(now, 900)) : 0),
        ),
        chunk(status.label, status.fg, { bold: true }),
        chunk(" · GPT-Live", p.muted),
      ]
      if (state.voice) left.push(chunk(` · ${state.voice}`, p.muted))
      if (state.call) left.push(chunk(` · call ${state.call}`, p.dim))
      if (state.phase === "live" && state.liveAt) left.push(chunk(`  ${duration(now - state.liveAt)}`, p.text))
      const full: Chunk[] = [
        chunk(shortcut("gptlive.mute", "/voice-mute"), p.muted),
        chunk(state.muted ? " unmute" : " mute", p.dim),
        chunk(`   ${shortcut("gptlive.toggle", "/voice")}`, p.muted),
        chunk(' end · or say "end the call"', p.dim),
      ]
      const short: Chunk[] = [chunk(`${shortcut("gptlive.toggle", "/voice")}`, p.muted), chunk(" end", p.dim)]
      // Narrower strips drop the spoken hint first, then everything but the end key.
      const keys: Chunk[] = [
        chunk(shortcut("gptlive.mute", "/voice-mute"), p.muted),
        chunk(state.muted ? " unmute  " : " mute  ", p.dim),
        ...short,
      ]
      const hints = [full, keys, short].find((option) => width(left) + width(option) + 2 <= total) ?? short
      header.content = styled(row(left, hints, total))

      // Activity line.
      const you: Chunk[] = [
        chunk("you ", p.mic[1]),
        chunk(state.muted ? "muted" : state.micLevel > 0.12 ? "speaking" : "listening", state.muted ? p.error : p.dim),
      ]
      if (state.speakerLevel > 0.12) you.push(chunk("   ", p.dim), chunk("GPT-Live speaking", p.speaker[1]))
      if (state.voiceActivity) {
        you.push(
          chunk("   "),
          chunk(`${spinner(now)} `, p.speaker[1]),
          ...shimmerChunks(state.voiceActivity, now, p.muted, p.speaker[0]),
        )
      }
      const main: Chunk[] = state.mainActivity
        ? [
            chunk(`${spinner(now + 400)} `, p.accent),
            chunk("OpenCode ", p.text),
            ...shimmerChunks(state.mainActivity, now + 900, p.muted, p.accent),
            ...(state.queued ? [chunk(` · ${state.queued} queued`, p.dim)] : []),
          ]
        : [chunk(state.queued ? `OpenCode · ${state.queued} queued` : "OpenCode idle", p.dim)]
      activity.content = styled(row(you, main, total))
    },
  }
}

function rgb(color: RGBA): Rgb {
  const [r, g, b] = color.toInts()
  return [r, g, b]
}

// Speaker colors are fixed rather than taken from the theme: themes often map their hues to
// greys or teals, and telling you and GPT-Live apart at a glance matters more than matching.
const AURA_USER = [
  [80, 225, 255],
  [45, 140, 255],
] as const
const AURA_ASSISTANT = [
  [175, 110, 255],
  [255, 85, 205],
] as const

function auraPalette(p: Palette): AuraPalette {
  return {
    user: AURA_USER,
    assistant: AURA_ASSISTANT,
    rest: [rgb(mix(p.muted, p.text, 0.35)), rgb(p.muted)],
    connecting: [255, 190, 90],
    muted: rgb(mix(p.muted, p.error, 0.2)),
  }
}

const AURA_COLS = 24

/**
 * The voice aura: a glowing woven ring that swells with the voice, cyan while you speak and
 * violet while GPT-Live speaks, with a one-line caption underneath. Drawn as an image where
 * the terminal supports it, otherwise with half-block characters.
 */
export function voiceAura(context: Context, voice: VoiceController, visible: () => boolean, layer: string): View {
  const renderer = context.renderer
  const root = new core.BoxRenderable(renderer, {
    flexDirection: "column",
    alignItems: "center",
    flexShrink: 0,
    paddingTop: 1,
    paddingBottom: 1,
  })
  const caption = new core.TextRenderable(renderer, { content: "", wrapMode: "none", height: 1, flexShrink: 0 })
  let surface: Surface = pickSurface(context, layer, AURA_COLS / 2)
  root.add(surface.node)
  root.add(caption)
  root.visible = false

  let canvas: AuraCanvas | undefined
  let level = 0
  let speaker = 1
  let last = 0

  const hide = () => {
    surface.hide()
    if (root.visible) root.visible = false
  }

  return {
    root,
    animating: () => visible() && voice.active,
    interval: () => surface.interval,
    suspend: hide,
    dispose: () => surface.dispose(),
    update(now) {
      if (!visible() || !voice.active) return hide()
      if (!root.visible) root.visible = true
      if (!surface.healthy()) {
        debug({ event: "surface-fallback", layer, from: surface.kind })
        surface.dispose()
        root.remove(surface.node)
        surface.node.destroyRecursively()
        surface = fallbackSurface(context, AURA_COLS / 2)
        root.add(surface.node, 0)
      }
      const state = voice.state
      const p = palette(context.theme)

      // Time-based smoothing: quick to swell, slower to settle, the same at any frame rate.
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      const mic = state.muted ? 0 : state.micLevel
      const target = Math.max(mic, state.speakerLevel)
      level += (target - level) * (1 - Math.exp(-dt / (target > level ? 0.04 : 0.2)))
      // Hold the last speaker's identity through pauses instead of drifting to a blend.
      if (target > 0.04) speaker += ((state.speakerLevel >= mic ? 1 : 0) - speaker) * (1 - Math.exp(-dt / 0.15))

      const available = (root.parent?.width ?? AURA_COLS + 2) - 2
      const cols = Math.max(12, Math.min(AURA_COLS, available - (available % 2)))
      const input = {
        time: now - state.startedAt,
        phase: state.phase,
        liveFor: state.liveAt ? now - state.liveAt : Number.POSITIVE_INFINITY,
        // Perceptual curve: quiet speech should still move the ring.
        level: Math.min(1, Math.sqrt(level) * 1.1),
        speaker,
        muted: state.muted,
        palette: auraPalette(p),
      }
      if (process.env.GPT_LIVE_DEBUG && Math.floor(now / 1000) !== Math.floor((now - dt * 1000) / 1000))
        debug({
          event: "aura",
          layer,
          level: input.level,
          speaker,
          mic,
          out: state.speakerLevel,
          palette: input.palette,
        })
      surface.draw(
        (pixelWidth, pixelHeight) => {
          if (!canvas || canvas.width !== pixelWidth || canvas.height !== pixelHeight)
            canvas = new AuraCanvas(pixelWidth, pixelHeight)
          return canvas.draw(input)
        },
        cols,
        cols / 2,
        p.bg,
      )

      const talking = state.speakerLevel > 0.12 ? "assistant" : mic > 0.12 ? "user" : undefined
      const words: Chunk[] =
        state.phase === "connecting"
          ? [chunk(`${spinner(now)} connecting`, p.warn)]
          : state.phase === "closing"
            ? [chunk("ending call", p.muted)]
            : state.muted
              ? [chunk("⊘ muted", p.error)]
              : talking === "assistant"
                ? [chunk("GPT-Live speaking", core.RGBA.fromInts(...AURA_ASSISTANT[0], 255))]
                : talking === "user"
                  ? [chunk("you're speaking", core.RGBA.fromInts(...AURA_USER[0], 255))]
                  : [chunk("listening", p.dim)]
      if (state.phase === "live" && state.liveAt) words.push(chunk(`  ${duration(now - state.liveAt)}`, p.muted))
      caption.content = styled(words)
    },
  }
}

/** A small live indicator for the footer. */
export function footerBadge(context: Context, voice: VoiceController): View {
  const text = new core.TextRenderable(context.renderer, { content: "", wrapMode: "none", height: 1 })
  text.visible = false
  return {
    root: text,
    animating: () => voice.active,
    update(now) {
      const show = voice.active
      if (text.visible !== show) text.visible = show
      if (!show) return
      const state = voice.state
      const p = palette(context.theme)
      const dot =
        state.phase === "connecting"
          ? chunk(spinner(now), p.warn)
          : state.muted
            ? chunk("⊘", p.error)
            : chunk("●", mix(p.live, p.accent, pulse(now, 900)))
      text.content = styled([
        dot,
        chunk(" voice", p.muted),
        ...(state.phase === "live" && state.liveAt ? [chunk(` ${duration(now - state.liveAt)}`, p.dim)] : []),
      ])
    },
  }
}

/**
 * Drives every mounted view: redraws on state changes, and while anything is animating at
 * the fastest rate an animating view asks for (60 fps for the image aura, else 30). Views whose renderables were removed by the host are dropped automatically.
 */
export class Frames {
  private readonly views = new Set<View>()
  /** The last error each view threw, so a view that fails every frame is logged once. */
  private readonly failures = new WeakMap<View, string>()
  private timer: ReturnType<typeof setInterval> | undefined
  private period = 0
  private readonly stopListening: () => void

  constructor(private readonly voice: VoiceController) {
    this.stopListening = voice.onChange(() => this.tick())
  }

  mount(view: View) {
    this.views.add(view)
    this.tick()
    return view.root
  }

  private tick() {
    const now = Date.now()
    let animating = false
    let period = 33
    for (const view of this.views) {
      if (view.root.isDestroyed) {
        view.dispose?.()
        this.views.delete(view)
        continue
      }
      try {
        view.update(now)
        this.failures.delete(view)
        if (view.animating(now)) {
          animating = true
          period = Math.min(period, view.interval?.() ?? 33)
        }
      } catch (error) {
        // Keep other views and the call alive if one view fails to draw; the view stays
        // mounted so it recovers on its own once the cause goes away.
        const message = String(error)
        if (this.failures.get(view) !== message) {
          this.failures.set(view, message)
          debug({ event: "view-error", error: message })
        }
      }
    }
    if (this.timer && (!animating || period !== this.period)) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    if (animating && !this.timer) {
      this.period = period
      this.timer = setInterval(() => this.tick(), period)
    }
  }

  dispose() {
    this.stopListening()
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    for (const view of this.views) {
      view.dispose?.()
      if (!view.root.isDestroyed) view.root.destroyRecursively()
    }
    this.views.clear()
  }
}
