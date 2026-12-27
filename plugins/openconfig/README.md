# OpenConfig for OpenCode

Use `/dictate` for [local Linux dictation](src/dictation/README.md) or `/voice` for GPT-Live calls.
Finish one before starting the other. Only calls require a ChatGPT account.

This local version of [opencode-gpt-live](https://github.com/malhashemi/opencode-gpt-live) uses Sol and keeps
one voice conversation per chat. You can talk while OpenCode works and hear the result when it finishes.

## GPT-Live requirements

- [OpenCode](https://opencode.ai) V2.
- A ChatGPT account signed in to OpenCode: run `/connect`, choose OpenAI, then "ChatGPT Pro/Plus". Voice availability
  and usage limits depend on your ChatGPT plan.
- A microphone and speakers (or headphones).
- **Linux:** ALSA (`libasound2`), which PipeWire and PulseAudio systems already provide. Turning down other apps during
  calls uses `pactl`.

## Install

Run `bun install` in `plugins/openconfig`. The repository's `opencode.json` loads both features.
Remove any separate dictation entry from `cli.json`. This repository sets `voiceModel` to `openai/gpt-6.3-astra`.
For global use, point `~/.config/opencode/opencode.json` at the absolute path to the same folder.
The example below uses a path relative to the repository config:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./plugins/openconfig"]
}
```

The audio helper for your platform comes with the plugin as a prebuilt package. If it is missing, the
plugin downloads it from the matching [GitHub release](https://github.com/malhashemi/opencode-gpt-live/releases) and
checks it against the release's SHA-256 checksums before running it.

On macOS, the first call asks for microphone access for your terminal app.

## Usage

1. Run `/voice`, or press <kbd>ctrl</kbd>+<kbd>x</kbd> <kbd>v</kbd>. Without a session open, the call starts in a new
   one.
2. Talk. For example:
   - "What does this project do?"
   - "Add a dark mode toggle to the settings page, then run the tests."
   - "How's it going?" · "Actually, use the existing theme hook instead." · "Stop that."
3. Hang up by saying "end the call", running `/voice` again, or pressing <kbd>ctrl</kbd>+<kbd>x</kbd> <kbd>v</kbd>.

During a call, the right sidebar shows the voice aura and call timer. The strip above the prompt shows who's
talking, what OpenCode is doing and the call keys.

### Commands and keys

| Command        | Key                                       | What it does                                 |
| -------------- | ----------------------------------------- | -------------------------------------------- |
| `/voice`       | <kbd>ctrl</kbd>+<kbd>x</kbd> <kbd>v</kbd> | Start or end a call                          |
| `/mute`        | <kbd>ctrl</kbd>+<kbd>y</kbd>              | Mute or unmute your microphone               |

Every command is also in the <kbd>ctrl</kbd>+<kbd>p</kbd> palette. Keys can be changed; see
[Configuration](#configuration).

### Terminal support

The aura picks the best way your terminal can draw it:

| Terminal                                                     | Aura                                    |
| ------------------------------------------------------------ | --------------------------------------- |
| Kitty graphics protocol (Ghostty, kitty)                     | Anti-aliased image, 30 frames/second    |
| [herdr](https://github.com/herdrdev/herdr)                   | Image through herdr's pane graphics API |
| Anything else (tmux, iTerm2, Terminal.app, Windows Terminal) | Half-block characters in true color     |

## Configuration

Pass options with the object form of the plugin entry. Every option is optional.

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/openconfig",
      "options": {
        "duck": true,
        "keybinds": { "toggle": "<leader>v", "mute": ["ctrl+y", "f9"] },
      },
    },
  ],
}
```

| Option                   | Default                                                    | Description                                                                                                          |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `keybinds`               | `{ toggle: "<leader>v", mute: "ctrl+y" }`                  | Keys for `toggle` and `mute`. A key, a list of keys, or `false`.                                                     |
| `duck`                   | `true`                                                     | Turn other apps' audio down during calls and restore it afterwards.                                                  |
| `instructions`           |                                                            | Extra instructions appended to GPT-Live's prompt, such as a preferred language or tone.                              |
| `voiceAgentInstructions` |                                                            | Extra instructions appended to the voice agent's prompt.                                                             |
| `prompts`                |                                                            | Replace a built-in prompt: `{ "gptLive": "<path>", "voiceAgent": "<path>" }`. See [Custom prompts](#custom-prompts). |
| `voiceModel`             | `"openai/gpt-6.1-sol"`                                     | Model for the background agent that thinks for GPT-Live, as `provider/model`.                                        |
| `voiceVariant`           | `"medium"`                                                 | Thinking level for that model.                                                                                       |
| `log`                    | `true`                                                     | Keep a local log of each call (see [Privacy](#privacy)).                                                             |
| `visual`                 | automatic                                                  | Force the aura's drawing method: `kitty`, `herdr` or `blocks`.                                                       |

### Custom prompts

[gpt-live.md](src/server/prompts/gpt-live.md) guides the spoken conversation.
[voice-agent.md](src/server/prompts/voice-agent.md) guides reasoning and tool use.
To override either prompt, point the plugin at a Markdown file:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/openconfig",
      "options": {
        "prompts": { "gptLive": "~/.config/opencode/voice/gpt-live.md", "voiceAgent": ".opencode/voice-agent.md" },
      },
    },
  ],
}
```

Relative paths resolve against the project and `~` expands to your home directory. `{{project}}` and `{{directory}}`
are filled in, and HTML comments are dropped. Prompts are read at the start of every call, so edits apply to the next
call. If a custom prompt can't be read, the plugin shows a notification and uses the built-in one.

## How it works

```mermaid
flowchart LR
  you((You)) <-->|microphone, speaker| host["gpt-live-host<br/>Rust: WebRTC, echo cancellation, Opus"]
  host <-->|WebRTC audio| live["GPT-Live<br/>OpenAI real-time voice"]
  tui["Terminal plugin<br/>aura, keys"] <-->|stdio JSON| host
  tui <-->|RPC| server["Server plugin<br/>ChatGPT sign-in, call setup"]
  server <-->|control WebSocket| live
  server -->|hand-off| voice["Voice session<br/>thinks for GPT-Live"]
  voice -->|queue, steer, stop, permissions| main["Your OpenCode session<br/>does the work"]
  main -.->|progress, results| voice
```

- **gpt-live-host** is a small native program that owns the audio: WebRTC to OpenAI, the microphone and speaker,
  echo cancellation, noise suppression and Opus encoding. The plugin talks to it over newline-delimited JSON on stdio.
- **The server plugin** holds your ChatGPT credentials, creates the call, joins its control channel and bridges GPT-Live
  to OpenCode. The native helper never sees your credentials.
- **The voice session** is a separate OpenCode session per coding session. When GPT-Live needs to act or look something
  up, it hands off to this session's agent, which can only talk to your main session: queue or steer work, check on it,
  read what it did, stop it and answer its permission prompts. It cannot read files or run commands itself.
- **Your main session** does the actual work, exactly as if you had typed the request.

## Privacy

- Audio travels directly between your computer and OpenAI over an encrypted WebRTC connection, under your ChatGPT
  account and OpenAI's terms.
- Your ChatGPT credentials stay in OpenCode; the plugin reads them from OpenCode's ChatGPT sign-in.
- Each call writes a local log of transcripts and events to `~/.local/state/opencode-gpt-live/calls/`
  (`$XDG_STATE_HOME` if set, `%LOCALAPPDATA%` on Windows). Set `"log": false` to turn it off.
- The voice conversation is an ordinary OpenCode session, stored like any other.

## Troubleshooting

| Symptom                                              | Fix                                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| "GPT-Live needs your ChatGPT subscription", or a 401 | Run `/connect`, choose OpenAI, then "ChatGPT Pro/Plus".                                         |
| 403 error when the call starts                       | Your ChatGPT plan may not include voice, or the voice allowance is used up.                     |
| GPT-Live can't hear you (macOS)                      | Allow microphone access for your terminal in System Settings → Privacy & Security → Microphone. |
| No audio on Linux                                    | Install `libasound2` (Debian/Ubuntu) or `alsa-lib` (Fedora, Arch).                              |
| The aura looks blocky                                | Your terminal has no image support; the half-block version is the fallback.                     |

## Acknowledgments

Built on [OpenCode](https://opencode.ai) and [OpenTUI](https://github.com/anomalyco/opentui). The audio helper uses
[webrtc-rs](https://github.com/webrtc-rs/webrtc), [cpal](https://github.com/RustAudio/cpal),
[sonora](https://crates.io/crates/sonora) (WebRTC's audio processing in Rust), [Opus](https://opus-codec.org) and
[rubato](https://github.com/HEnquist/rubato). Third-party licenses are listed in [NOTICE](NOTICE).

## Disclaimer

This is an independent project, not affiliated with or endorsed by OpenAI or the OpenCode team. ChatGPT and GPT-Live
are trademarks of OpenAI. The plugin uses the voice service that comes with a ChatGPT subscription, which OpenAI may
change at any time.

## License

GPT-Live: [MIT](LICENSE) © M. Adel Alhashemi. Dictation: [Apache-2.0](src/dictation/LICENSE).
