/**
 * OpenCode maps `@opentui/core` to its own runtime copy only for imports in the plugin's
 * entry file. The entry passes the module in, so every renderable belongs to the host.
 */
import type * as OpenTUI from "@opentui/core"

export type Core = typeof OpenTUI

export let core: Core

export function useCore(value: Core) {
  core = value
}
