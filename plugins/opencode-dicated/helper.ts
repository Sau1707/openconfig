import { dlopen, ptr } from "bun:ffi"
// Adapted from Uncode (Apache-2.0); changed for a cancellable TUI helper.
import { createHash, randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { mkdir, readFile, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { hasSpeech, joinPhrases, segmentAudio, type Message } from "./session.ts"
import { muteOutput } from "./audio.ts"
import { voxNexus } from "./voxnexus.ts"

const engineRevision = "93e88ede867e4311c39151285e74df513e4b835b"
const modelRevision = "ca5287601bef25af26dcf2e1b2bdc0843a7c19e5"
const modelHash = "b6e02f048568ac5d01a2042556c658061e699acbc0aa2a1439f52f3d461dffeb"
const controller = new AbortController()
let stopRecording: (() => void) | undefined

function send(message: Message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

async function writeAtomic(destination: string, bytes: Uint8Array | ArrayBuffer) {
  const temporary = `${destination}.${randomUUID()}.partial`
  try {
    await Bun.write(temporary, bytes)
    await rename(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function download(url: string, destination: string, hash?: string) {
  const valid = (bytes: Uint8Array) => !hash || createHash("sha256").update(bytes).digest("hex") === hash
  try {
    const bytes = await readFile(destination)
    if (valid(bytes)) return bytes
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  const response = await fetch(url, { signal: controller.signal })
  if (!response.ok) throw new Error(`Asset download failed: HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!bytes.length) throw new Error("Downloaded asset is empty")
  if (!valid(bytes)) throw new Error("Whistle model checksum mismatch")
  await writeAtomic(destination, bytes)
  return bytes
}

async function prepareEngine() {
  if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch))
    throw new Error("Dictation currently supports Linux x64 and arm64 only")
  const directory = join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"),
    "opencode-dicated",
    `${engineRevision}-${modelRevision}`,
  )
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const model = join(directory, "whistle.cact")
  const arch = process.arch === "x64" ? "x86_64" : "aarch64"
  const libraryPath = join(directory, `libneedle3-${arch}.so`)
  if (!(await Bun.file(libraryPath).exists())) {
    if (!Bun.which("unzip")) throw new Error("Missing unzip; see the plugin README")
    const wheel = `cactus_needle-3.3.1-py3-none-manylinux2014_${arch}.whl`
    const wheelPath = join(directory, wheel)
    await download(
      `https://huggingface.co/Cactus-Compute/needle3/resolve/${engineRevision}/python/${wheel}`,
      wheelPath,
    )
    const child = Bun.spawn(["unzip", "-p", wheelPath, "needle/libneedle3.so"], {
      stdout: "pipe", stderr: "pipe", signal: controller.signal,
    })
    const [bytes, stderr, code] = await Promise.all([
      new Response(child.stdout).arrayBuffer(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    if (code !== 0 || !bytes.byteLength) throw new Error(`Engine extraction failed: ${stderr}`)
    await writeAtomic(libraryPath, bytes)
  }
  const weights = await download(
    `https://huggingface.co/Cactus-Compute/whistle/resolve/${modelRevision}/whistle.cact`,
    model,
    modelHash,
  )
  const library = dlopen(libraryPath, {
    needle_load: { args: ["ptr", "u64"], returns: "i32" },
    needle_transcribe: {
      args: ["ptr", "i32", "ptr", "ptr", "i32", "ptr", "i32"], returns: "i32",
    },
    needle_last_error: { args: [], returns: "cstring" },
  })
  return { library, weights }
}

function record(audio: ReturnType<typeof segmentAudio>) {
  const child = spawn("pw-record", ["--raw", "--format", "s16", "--rate", "16000", "--channels", "1", "-"], {
    stdio: ["ignore", "pipe", "pipe"],
  })
  let failure: unknown
  let stopped = false
  let stderr = ""
  let killTimer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    if (stopped) return
    stopped = true
    child.kill("SIGINT")
    killTimer = setTimeout(() => child.kill("SIGKILL"), 1000)
  }
  stopRecording = stop
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(killTimer)
      stopRecording = undefined
    }
    child.once("spawn", () => send({ type: "recording" }))
    child.stdout.on("data", (chunk: Buffer) => {
      if (failure || controller.signal.aborted) return
      try {
        audio.push(chunk)
      } catch (error) {
        failure = error
        stop()
      }
    })
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000) })
    child.once("error", (error) => { cleanup(); reject(error) })
    child.once("close", (code, signal) => {
      cleanup()
      if (controller.signal.aborted) return reject(new Error("Recording cancelled"))
      if (!stopped && (code !== 0 || signal))
        return reject(new Error(`Microphone failed: ${stderr.trim() || signal || code}`))
      if (failure) return reject(failure)
      resolve()
    })
  })
}

function cancel() {
  controller.abort()
  stopRecording?.()
}

const input = createInterface({ input: process.stdin })
input.on("line", (line) => {
  if (line === "stop") stopRecording?.()
  if (line === "cancel") cancel()
})
input.on("close", cancel)
process.on("SIGTERM", cancel)
process.on("SIGINT", cancel)

async function dictate() {
  for (const command of ["pw-record", "wpctl"])
    if (!Bun.which(command)) throw new Error(`Missing ${command}; see the plugin README`)
  let spoken = false
  function emit(text: string) {
    if (!text) return
    send({ type: "transcript", text })
    spoken = true
  }
  const stream = process.env.DICTATION_MODEL === "whistle" ? undefined : voxNexus(emit)
  const engine = stream ? undefined : await prepareEngine()
  try {
    controller.signal.throwIfAborted()
    const symbols = engine?.library.symbols
    if (engine && symbols && symbols.needle_load(ptr(engine.weights), engine.weights.byteLength) < 0)
      throw new Error(symbols.needle_last_error()?.toString() ?? "Model load failed")
    const output = Buffer.alloc(262144)
    const phrases = joinPhrases()
    function transcribe(audio: Float32Array) {
      if (!symbols || !hasSpeech(audio)) return
      if (symbols.needle_transcribe(ptr(audio), audio.length, null, null, 0, ptr(output), output.length) < 0)
        throw new Error(symbols.needle_last_error()?.toString() ?? "Transcription failed")
      const end = output.indexOf(0)
      if (end < 0) throw new Error("Invalid transcription output")
      const result = JSON.parse(output.toString("utf8", 0, end))
      if (typeof result.text !== "string") throw new Error("Whistle returned an invalid transcript")
      emit(phrases.append(result.text))
    }
    const audio = stream ?? segmentAudio(transcribe)
    const restoreOutput = await muteOutput()
    try {
      controller.signal.throwIfAborted()
      await record(audio)
    } finally {
      await restoreOutput()
    }
    controller.signal.throwIfAborted()
    send({ type: "transcribing" })
    audio.flush()
    const ending = phrases.finish()
    if (ending || !spoken) send({ type: "transcript", text: ending })
  } finally {
    engine?.library.close()
  }
}

try {
  await dictate()
} catch (error) {
  if (!controller.signal.aborted) {
    send({ type: "error", message: error instanceof Error ? error.message : String(error) })
    process.exitCode = 1
  }
} finally {
  input.close()
}
