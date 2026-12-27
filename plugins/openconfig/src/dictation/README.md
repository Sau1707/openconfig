# OpenConfig dictation

Local Linux voice dictation for the OpenCode terminal UI.

## Requirements

- OpenCode V2 with the TUI plugin API.
- Bun 1.4.3 or newer on `PATH`.
- Ubuntu/Debian Linux, x64 or arm64, with a working PipeWire microphone.
- `pw-record` (Ubuntu package `pipewire-bin`), `wpctl` (`wireplumber`), and `unzip`.

Follow the [plugin installation steps](../../README.md#install). For English streaming, accept the [VoxNexus ASR Community License](https://huggingface.co/voxnexusai/VoxNexus-ASR-en-24M-v1), sign in with `hf auth login`, and run:

```sh
dir="${XDG_CACHE_HOME:-$HOME/.cache}/opencode-dicated/voxnexus"
hf download voxnexusai/VoxNexus-ASR-en-24M-v1 --include 'int8/*' --local-dir "$dir"
(cd "$dir/int8" && sha256sum -c SHA256SUMS)
```

Powered by VoxNexus. The plugin runs the INT8 model locally with sherpa-onnx. Audio stays on your device.

If the model files are absent or `DICTATION_MODEL=whistle` is set, the plugin uses Whistle in segments of up to five seconds. The first Whistle recording downloads the model (~17 MB) and native engine from pinned Hugging Face revisions and verifies the model's SHA-256.

## Configuration

Set `shortcut` and `bun` in the same `options` object as GPT-Live in `opencode.json`.
They default to `ctrl+alt+d` and `bun`. Use an absolute path if the terminal cannot find Bun.

## Use

Click the microphone in the terminal prompt footer. You can also press **Ctrl+Alt+D** or invoke `/dictate`. Text appears every few seconds as you speak. Recording has no time limit. Click **Stop recording** or use the shortcut again to finish the last phrase. **Cancel** or `/dictate-cancel` discards pending audio and text. Text already inserted stays in the prompt.

The terminal inserts text into the original prompt if it still has focus. Otherwise, return to that prompt and click **Insert transcript** or use the shortcut. Nothing is automatically submitted, and the clipboard is not used.

The default system audio output is muted while recording; the microphone stays active. Its previous mute state is restored when recording stops, is cancelled, or fails. Volume levels are unchanged. If muting fails, recording does not start. Force-killing the helper can prevent restoration.

## Development

```sh
bun install
bun run typecheck
bun test
```

Automated checks do not replace a live microphone and TUI smoke test.

## Credits

The native Whistle integration and PCM recording approach are adapted from [Uncode](https://github.com/xLongLink/uncode), Copyright LongLink 2026, Apache-2.0. See `LICENSE`.

Whistle is provided by [Cactus Compute](https://huggingface.co/Cactus-Compute/whistle), Apache-2.0. Model revision: `ca5287601bef25af26dcf2e1b2bdc0843a7c19e5`; engine revision: `93e88ede867e4311c39151285e74df513e4b835b`. Downloaded model and engine artifacts remain subject to their upstream licenses.
