import { describe, expect, test } from "bun:test"
import { decodePCM, hasSpeech, joinPhrases, parseMessage, segmentAudio } from "./session.ts"
import { fileURLToPath } from "node:url"

test("joins interrupted phrases while streaming and finishes the last sentence", () => {
  const stream = joinPhrases()
  let text = stream.append("Things should appear.")
  expect(text).toBe("Things should appear")
  for (const part of ["", "in the prompt.", "It should.", "Be easy.", "Is it?", "Yes."])
    text += stream.append(part)
  expect(text + stream.finish()).toBe("Things should appear in the prompt. It should be easy. Is it? Yes.")
})

test("keeps intentional repetition and proper names", () => {
  const stream = joinPhrases()
  const text = ["It's quite good", "Good, good.", "I use", "OpenCode."].map(stream.append).join("")
  expect(text + stream.finish()).toBe("It's quite good, good, good. I use OpenCode.")
})

describe("helper messages", () => {
  test("accepts recording states and transcript text", () => {
    expect(parseMessage('{"type":"recording"}')).toEqual({ type: "recording" })
    expect(parseMessage('{"type":"transcribing"}')).toEqual({ type: "transcribing" })
    expect(parseMessage('{"type":"transcript","text":"A cabin by a lake"}'))
      .toEqual({ type: "transcript", text: "A cabin by a lake" })
    expect(parseMessage('{"type":"error","message":"No microphone"}'))
      .toEqual({ type: "error", message: "No microphone" })
  })

  test("rejects malformed helper output", () => {
    for (const line of ["not json", "null", '{}', '{"type":"transcript","text":42}', '{"type":"submit"}'])
      expect(() => parseMessage(line)).toThrow()
  })
})

describe("microphone PCM", () => {
  test("ignores room tone and a brief click but keeps a quiet phrase", () => {
    const audio = Float32Array.from({ length: 24000 }, (_, i) => 0.006 * Math.sin(i / 20))
    audio[12000] = 0.9
    expect(hasSpeech(audio)).toBe(false)
    for (let i = 4000; i < 10000; i++) audio[i] += 0.02 * Math.sin(i / 12)
    expect(hasSpeech(audio)).toBe(true)
  })

  test("streams past 30 seconds and preserves every sample across pauses and stop", () => {
    const bytes = Buffer.alloc(32 * 32000 + 4000, 17)
    bytes.fill(0, 64000, 80000)
    bytes.fill(7, 600000, 610000)
    const parts: Buffer[] = []
    const audio = segmentAudio(samples => {
      const part = Buffer.alloc(samples.length * 2)
      samples.forEach((sample, i) => part.writeInt16LE(sample * 32768, i * 2))
      parts.push(part)
    })
    for (let i = 0; i < bytes.length; i += 4095) audio.push(bytes.subarray(i, i + 4095))
    expect(parts[0].length).toBeLessThanOrEqual(80000)
    expect(Buffer.concat(parts).length).toBeGreaterThan(27 * 32000)
    audio.flush()
    expect(Buffer.concat(parts).equals(bytes)).toBe(true)
  })

  test("decodes signed little-endian samples without exceeding the sample range", () => {
    const bytes = Buffer.alloc(8)
    const samples = [-32768, 0, 16384, 32767]
    samples.forEach((sample, index) => bytes.writeInt16LE(sample, index * 2))
    expect([...decodePCM(bytes)]).toEqual([-1, 0, 0.5, 32767 / 32768])
  })

  test("handles empty audio and ignores an incomplete trailing sample", () => {
    expect([...decodePCM(Buffer.alloc(0))]).toEqual([])
    expect([...decodePCM(Buffer.from([0, 64, 255]))]).toEqual([0.5])
  })
})

test("helper reports missing dependencies without recording or downloading assets", async () => {
  const child = Bun.spawn([process.execPath, fileURLToPath(new URL("./helper.ts", import.meta.url))], {
    env: { ...process.env, PATH: "" },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ])
  child.stdin.end()
  expect(code).toBe(1)
  expect(stderr).toBe("")
  expect(parseMessage(stdout.trim())).toMatchObject({ type: "error" })
  expect(stdout).not.toContain('"type":"recording"')
})
