import { readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

export type PromptName = "gpt-live" | "voice-agent"

const LABELS: Record<PromptName, string> = { "gpt-live": "GPT-Live", "voice-agent": "voice agent" }

export interface PromptInput {
  /** Path to a replacement Markdown file. */
  override?: string
  /** Text appended as additional instructions from the user. */
  extra?: string
  /** Relative override paths resolve against this directory (the project). */
  directory: string
  /** Values for {{placeholders}}. */
  variables: Record<string, string>
}

export interface LoadedPrompt {
  text: string
  /** Problems worth telling the user about, e.g. an override that could not be read. */
  notices: string[]
}

function readPromptSource(source: string | URL): string {
  const text = readFileSync(source, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim()
  if (!text) throw new Error("it is empty")
  return text
}

/** Fills {{name}} placeholders; unknown ones are left as written. */
export function renderPrompt(template: string, variables: Record<string, string>) {
  return template.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (match, name: string) => variables[name] ?? match)
}

export function resolvePromptPath(value: string, directory: string) {
  const expanded = value === "~" || value.startsWith("~/") ? path.join(os.homedir(), value.slice(1)) : value
  return path.resolve(directory, expanded)
}

export function loadPrompt(name: PromptName, input: PromptInput): LoadedPrompt {
  const notices: string[] = []
  let template: string | undefined
  if (input.override?.trim()) {
    const source = resolvePromptPath(input.override.trim(), input.directory)
    try {
      template = readPromptSource(source)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      notices.push(`Could not use your ${LABELS[name]} prompt at ${source} (${reason}); using the built-in one.`)
    }
  }
  template ??= readPromptSource(new URL(`./prompts/${name}.md`, import.meta.url))
  let text = renderPrompt(template, input.variables)
  const extra = input.extra?.trim()
  if (extra) text = `${text}\n\nAdditional instructions from the user:\n${extra}`
  return { text, notices }
}
