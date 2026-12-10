import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Integration } from "@opencode/plugin"
import { generateImage, type ImageContext } from "./images.ts"

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64"
)
let directory: string
let context: ImageContext
let methodID: string
let http: ReturnType<typeof spyOn<typeof globalThis, "fetch">>

beforeEach(async () => {
  directory = await mkdtemp(join(import.meta.dir, ".images-test-"))
  methodID = "chatgpt-browser"
  context = {
    directory,
    signal: new AbortController().signal,
    authorize: mock(async () => {}),
    connections: {
      active: async () => ({ type: "env", name: "TEST_CONNECTION" }),
      resolve: async () => ({
        type: "oauth",
        methodID: methodID as Integration.MethodID,
        refresh: "test-refresh",
        access: "test-access",
        expires: Date.now() + 60_000,
        metadata: { accountID: "test-account" }
      })
    }
  }
  http = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    data: [{ b64_json: png.toString("base64") }]
  }))
})

afterEach(async () => {
  http.mockRestore()
  await rm(directory, { recursive: true, force: true })
})

test("generates a PNG through Codex with permissions and without leaking credentials into the result", async () => {
  const path = await generateImage({ prompt: "An orange cat", path: "nested/cat.png" }, context)
  expect(await readFile(path)).toEqual(png)
  expect(context.authorize).toHaveBeenCalledWith("generate_image", ["openai/gpt-image-2"])
  expect(context.authorize).toHaveBeenCalledWith("edit", [path])
  const [url, request] = http.mock.calls[0]!
  expect(url).toBe("https://chatgpt.com/backend-api/codex/images/generations")
  const headers = new Headers(request?.headers)
  expect(headers.get("Authorization")).toBe("Bearer test-access")
  expect(headers.get("ChatGPT-Account-Id")).toBe("test-account")
  expect(path).not.toContain("test-access")
})

test("sends reference bytes to edits and checks read permission on the real file", async () => {
  await writeFile(join(directory, "reference.png"), png)
  await symlink(join(directory, "reference.png"), join(directory, "alias.png"))
  await generateImage({
    prompt: "Remove the background",
    images: ["alias.png"],
    background: "transparent",
    size: "1536x1024"
  }, context)
  expect(context.authorize).toHaveBeenCalledWith("read", [join(directory, "reference.png")])
  const [url, request] = http.mock.calls[0]!
  expect(url).toBe("https://chatgpt.com/backend-api/codex/images/edits")
  const body = JSON.parse(request!.body as string)
  expect(body.images[0].image_url).toBe(`data:image/png;base64,${png.toString("base64")}`)
  expect(body.background).toBe("transparent")
  expect(body.prompt).toContain("1536x1024")
})

test("rejects token-sharing login before any request or output", async () => {
  methodID = "chatgpt-token-sharing"
  await expect(generateImage({ prompt: "A cat" }, context)).rejects.toThrow("Codex browser (legacy)")
  expect(http).not.toHaveBeenCalled()
  expect(await readdir(directory)).toEqual([])
})

test("preserves existing files without spending a generation request", async () => {
  const path = join(directory, "cat.png")
  await writeFile(path, "original")
  await expect(generateImage({ prompt: "A cat", path }, context)).rejects.toThrow("already exists")
  expect(await readFile(path, "utf8")).toBe("original")
  expect(http).not.toHaveBeenCalled()
})

test("a denied read stops reference upload and output creation", async () => {
  await writeFile(join(directory, "reference.png"), png)
  context.authorize = mock(async (action) => {
    if (action === "read") throw new Error("Permission denied")
  })
  await expect(generateImage({ prompt: "A cat", images: ["reference.png"] }, context))
    .rejects.toThrow("Permission denied")
  expect(http).not.toHaveBeenCalled()
  expect(await readdir(directory)).toEqual(["reference.png"])
})

test("checks edit permission against a symlinked output directory's real path", async () => {
  const target = await mkdtemp(join(import.meta.dir, ".images-target-"))
  try {
    await symlink(target, join(directory, "output"))
    context.authorize = mock(async (action, resources) => {
      if (action === "edit" && resources.includes(join(target, "cat.png"))) throw new Error("Permission denied")
    })
    await expect(generateImage({ prompt: "A cat", path: "output/cat.png" }, context))
      .rejects.toThrow("Permission denied")
    expect(http).not.toHaveBeenCalled()
    expect(await readdir(target)).toEqual([])
  } finally {
    await rm(target, { recursive: true, force: true })
  }
})

test("reports HTTP failures without fallback, credential disclosure, or a success file", async () => {
  http.mockResolvedValue(new Response("test-access", { status: 401 }))
  await expect(generateImage({ prompt: "A cat" }, context)).rejects.toThrow("HTTP 401")
  expect(http).toHaveBeenCalledTimes(1)
  expect(await readdir(directory)).toEqual([])
})

test("rejects empty or non-image responses without writing output", async () => {
  for (const result of [{ data: [] }, { data: [{ b64_json: Buffer.from("not an image").toString("base64") }] }]) {
    http.mockResolvedValue(Response.json(result))
    await expect(generateImage({ prompt: "A cat" }, context)).rejects.toThrow()
  }
  expect(await readdir(directory)).toEqual([])
})

test("stopping a generation aborts its HTTP request and leaves no output", async () => {
  const controller = new AbortController()
  context.signal = controller.signal
  let started!: () => void
  const requestStarted = new Promise<void>((resolve) => { started = resolve })
  http.mockImplementation((async (_url, options) => {
    return await new Promise<Response>((_resolve, reject) => {
      options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true })
      started()
    })
  }) as typeof fetch)
  const pending = generateImage({ prompt: "A cat" }, context)
  await requestStarted
  controller.abort(new Error("Stopped"))
  await expect(pending).rejects.toThrow("Stopped")
  expect(await readdir(directory)).toEqual([])
})
