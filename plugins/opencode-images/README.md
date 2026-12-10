# opencode-images

Local OpenCode V2 server plugin for image generation and editing through a ChatGPT subscription.

## Getting started

Keep this folder at `~/.config/opencode/plugins/opencode-images`.
OpenCode discovers it automatically; no `plugins` config entry is needed.
Do not explicitly load a second copy from another checkout.

Run `/connect`, select OpenAI, and choose **Codex browser (legacy)** or **Codex device code (legacy)**.
The regular **Sign in with ChatGPT** flow and API keys do not work with this plugin.
OpenCode resolves and refreshes the active credential; the plugin does not read or store tokens on disk.

Ask the assistant to use `codex_image`, for example:

```text
Use codex_image to generate a watercolor orange cat and save it as cat.png.
```

Optional arguments:

- `images`: up to five local PNG, JPEG, or WebP references, totaling at most 20 MiB.
- `size`: desired dimensions from the tool's supported presets; exact dimensions are not guaranteed.
- `background`: `opaque` or `transparent`.
- `path`: output PNG path, relative to the session directory or absolute. Defaults to a unique file under `generated-images/`.

Existing output files are never overwritten. Generation and file access respect session permission rules.
Requests are cancellable and time out after ten minutes. The tool waits for completion; it is not a background job.
Errors never fall back to Grok or another provider.

The Codex backend chooses the model and quality, regardless of your built-in image tool's model setting.
This uses an unofficial subscription endpoint and counts toward your account's limits.

## Development

```sh
bun install
bun run typecheck
bun test
```

Automated tests use mocked HTTP responses; a live check needs a compatible Codex login.

## Credits

Codex endpoint and authentication handling adapted from
[opencode-gpt-imagegen](https://github.com/yuji-hatakeyama/opencode-gpt-imagegen),
Copyright (c) 2026 Yuji Hatakeyama, MIT. See `LICENSE`.
