export { parseMessage, type Message, type Status } from "../../desktop/protocol"

/** Require 80 ms of activity above the segment's background noise. */
export function hasSpeech(audio: Float32Array) {
  const frame = 320
  const levels: number[] = []
  for (let start = 0; start + frame <= audio.length; start += frame) {
    let energy = 0
    for (let i = start; i < start + frame; i++) energy += audio[i] ** 2
    levels.push(Math.sqrt(energy / frame))
  }
  if (levels.length < 4) return false
  levels.sort((a, b) => a - b)
  const noise = levels[Math.floor(levels.length * 0.1)]
  return levels[levels.length - 4] > Math.max(60 / 32768, noise * 2)
}

/** Delay a possible sentence boundary until the next phrase supplies context. */
export function joinPhrases() {
  let previous = ""
  let period = ""

  function append(phrase: string) {
    let text = phrase.trim()
    if (!text) return ""
    const continuation = /^\p{Ll}/u.test(text) || /\b(?:the|a|an|and|or|to|of|with|should|would|could)$/i.test(previous)
    let boundary = continuation ? "" : period
    if (previous && !boundary && !/[.!?]$/.test(previous)) {
      const repeat = /^[A-Z][a-z]+\b/.exec(text)?.[0]
      if (repeat && previous.split(/\s+/).at(-1) === repeat.toLowerCase()) {
        boundary = ","
        text = text[0].toLowerCase() + text.slice(1)
      } else {
        text = text.replace(
          /^(The|This|That|It|In|On|To|For|With|And|Or|But|Be|Is|Are|Was|Were|We|You|They)\b/,
          (word) => word.toLowerCase(),
        )
      }
    }
    const separator = !previous || /^[,;:.!?]/.test(text) ? "" : boundary + " "
    period = /[^.]\.$/.test(text) ? "." : ""
    previous = period ? text.slice(0, -1) : text
    return separator + previous
  }

  return { append, finish: () => period }
}

/** Split 16 kHz PCM at pauses or the quietest recent 20 ms frame. */
export function segmentAudio(emit: (audio: Float32Array) => void) {
  const frame = 640
  const buffer = Buffer.alloc(frame * 250)
  let size = 0
  let quiet = 0
  let lowest = Infinity
  let split = 0

  function flush(end = size) {
    if (end >= 2) emit(decodePCM(buffer.subarray(0, end)))
    buffer.copyWithin(0, end, size)
    size -= end
    quiet = 0
    lowest = Infinity
  }

  function push(chunk: Buffer) {
    for (let offset = 0; offset < chunk.length;) {
      const n = Math.min(frame - (size % frame), chunk.length - offset)
      chunk.copy(buffer, size, offset, offset + n)
      offset += n
      size += n
      if (size % frame) continue
      let energy = 0
      for (let i = size - frame; i < size; i += 2) energy += buffer.readInt16LE(i) ** 2
      quiet = energy < 320 * 180 ** 2 ? quiet + 1 : 0
      if (size >= frame * 175 && energy <= lowest) {
        lowest = energy
        split = size
      }
      if (size >= frame * 75 && quiet >= 16) flush()
      else if (size === buffer.length) flush(split)
    }
  }
  return { push, flush }
}

export function decodePCM(bytes: Buffer) {
  // Adapted from Uncode (Apache-2.0).
  return Float32Array.from({ length: Math.floor(bytes.length / 2) }, (_, index) => bytes.readInt16LE(index * 2) / 32768)
}
