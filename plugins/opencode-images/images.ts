import { randomUUID } from "node:crypto"
import { lstat, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import type { Context } from "@opencode/plugin/promise/plugin"

export interface ImageInput {
  prompt: string
  path?: string
  images?: readonly string[]
  size?: string
  background?: "opaque" | "transparent"
}

export interface ImageContext {
  directory: string
  connections: Pick<Context["integration"]["connection"], "active" | "resolve">
  authorize(action: string, resources: string[]): Promise<void>
  signal: AbortSignal
}

const endpoint = "https://chatgpt.com/backend-api/codex/images"
const maxImageBytes = 20 * 1024 * 1024
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function imageMime(data: Buffer): string {
  if (data.subarray(0, 8).equals(pngSignature)) return "image/png"
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "image/jpeg"
  if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp"
  throw new Error("Reference images must be PNG, JPEG, or WebP.")
}

async function outputPath(path: string): Promise<string> {
  try {
    await lstat(path)
    throw new Error(`Output already exists: ${path}. Choose another path.`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  let parent = dirname(path)
  const parts = [basename(path)]
  while (true) {
    try {
      return join(await realpath(parent), ...parts)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      parts.unshift(basename(parent))
      parent = dirname(parent)
    }
  }
}

/** Generate one PNG through the active legacy Codex connection, without provider fallback. */
export async function generateImage(input: ImageInput, context: ImageContext): Promise<string> {
  const connection = await context.connections.active("openai")
  const credential = connection ? await context.connections.resolve(connection) : undefined
  if (
    credential?.type !== "oauth" ||
    !["chatgpt-browser", "chatgpt-headless"].includes(credential.methodID)
  ) {
    throw new Error(
      'Connect OpenAI through /connect using "Codex browser (legacy)" or "Codex device code (legacy)". ' +
      '"Sign in with ChatGPT" and API keys are not supported by this plugin.'
    )
  }

  const requestedPath = resolve(context.directory, input.path ?? `generated-images/${randomUUID()}.png`)
  if (!requestedPath.toLowerCase().endsWith(".png")) throw new Error("Output path must end in .png.")
  const path = await outputPath(requestedPath)
  await context.authorize("generate_image", ["openai/gpt-image-2"])
  await context.authorize("edit", [path])

  const images: { image_url: string }[] = []
  let totalBytes = 0
  for (const reference of input.images ?? []) {
    const imagePath = await realpath(resolve(context.directory, reference))
    await context.authorize("read", [imagePath])
    const info = await stat(imagePath)
    totalBytes += info.size
    if (!info.isFile() || totalBytes > maxImageBytes) {
      throw new Error("Reference images must be files totaling at most 20 MiB.")
    }
    const data = await readFile(imagePath, { signal: context.signal })
    images.push({ image_url: `data:${imageMime(data)};base64,${data.toString("base64")}` })
  }

  context.signal.throwIfAborted()
  const accountID = credential.metadata?.accountID
  const response = await fetch(`${endpoint}/${images.length ? "edits" : "generations"}`, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${credential.access}`,
      "Content-Type": "application/json",
      originator: "opencode",
      ...(typeof accountID === "string" ? { "ChatGPT-Account-Id": accountID } : {})
    },
    body: JSON.stringify({
      prompt: input.size ? `${input.prompt}\nRequested image dimensions: ${input.size}.` : input.prompt,
      model: "gpt-image-2",
      quality: "auto",
      size: "auto",
      background: input.background ?? "opaque",
      ...(images.length ? { images } : {})
    }),
    signal: AbortSignal.any([context.signal, AbortSignal.timeout(10 * 60 * 1000)])
  })
  if (!response.ok) {
    await response.body?.cancel()
    const hint = response.status === 401 || response.status === 403
      ? " Reconnect OpenAI with a legacy Codex login and check your subscription."
      : response.status === 429 ? " Your account is rate limited; try later." : ""
    throw new Error(`Codex image request failed (HTTP ${response.status}).${hint}`)
  }

  const result: unknown = await response.json()
  const base64 = (result as { data?: { b64_json?: unknown }[] } | null)?.data?.[0]?.b64_json
  if (typeof base64 !== "string" || !base64.length || base64.length > 40 * 1024 * 1024) {
    throw new Error("Codex returned no image or an oversized image.")
  }
  const data = Buffer.from(base64, "base64")
  if (!data.subarray(0, 8).equals(pngSignature)) throw new Error("Codex did not return a PNG image.")
  context.signal.throwIfAborted()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data, { flag: "wx" })
  return path
}
