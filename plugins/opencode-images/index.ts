import { Plugin } from "@opencode/plugin"
import { generateImage, type ImageInput } from "./images.ts"

export default Plugin.define({
  id: "opencode-images",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "codex_image",
        description: [
          "Generate or edit one image through your ChatGPT subscription using legacy Codex OAuth.",
          "Use only when the user requests image creation or editing.",
          "Reference image paths are local PNG, JPEG, or WebP files, up to five totaling 20 MiB.",
          "Returns the saved PNG path. Existing files are never overwritten.",
          "The backend chooses model, quality, and exact dimensions. Never promise a specific model or pixel size.",
          "No API key or fallback provider is used."
        ].join(" "),
        input: {
          type: "object",
          properties: {
            prompt: { type: "string", minLength: 1, description: "What to generate or change." },
            path: {
              type: "string",
              minLength: 1,
              description: "PNG output path, relative to the session directory or absolute. Defaults to a new file under generated-images/."
            },
            images: { type: "array", maxItems: 5, items: { type: "string", minLength: 1 } },
            size: {
              type: "string",
              enum: ["1254x1254", "1536x1024", "1024x1536", "1448x1086", "1086x1448", "1672x941", "941x1672"],
              description: "Optional desired dimensions; the backend may choose different dimensions."
            },
            background: { type: "string", enum: ["opaque", "transparent"] }
          },
          required: ["prompt"],
          additionalProperties: false
        },
        options: { codemode: false },
        async execute(input, execution) {
          const session = await ctx.session.get({ sessionID: execution.sessionID })
          const path = await generateImage(input as ImageInput, {
            directory: session.location.directory,
            connections: ctx.integration.connection,
            signal: execution.signal,
            authorize: async (action, resources) => {
              await ctx.permission.assert({
                sessionID: execution.sessionID,
                agent: execution.agent,
                source: { type: "tool", messageID: execution.messageID, id: execution.id },
                action,
                resources,
                save: resources
              })
            }
          })
          return { content: `Saved image: ${path}`, metadata: { path } }
        }
      })
    })
  }
})
