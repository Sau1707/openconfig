/**
 * Pure animation math for the voice UI. Everything here is deterministic given a time,
 * so it can be unit-tested and rendered by any component.
 */

export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const

export type Phase = "idle" | "connecting" | "live" | "closing" | "error"

export function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

/** Shimmer: a soft highlight that sweeps across text. Returns 0..1 per character. */
export function shimmer(length: number, time: number, speed = 28, spread = 4) {
  const cycle = length + spread * 4
  const head = (((time / 1000) * speed) % cycle) - spread * 2
  return Array.from({ length }, (_, index) => {
    const gap = Math.abs(index - head)
    return clamp(1 - gap / spread)
  })
}

export function spinner(time: number, frames: readonly string[] = SPINNER, interval = 80) {
  return frames[Math.floor(time / interval) % frames.length]
}

/** 0..1 pulse for breathing indicators. */
export function pulse(time: number, period = 1400) {
  return 0.5 + 0.5 * Math.sin((time / period) * Math.PI * 2)
}

export function duration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(hours ? 2 : 1, "0")
  const ss = String(seconds).padStart(2, "0")
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}
