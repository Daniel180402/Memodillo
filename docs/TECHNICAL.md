# Technical docs

For installing and using Memodillo, start from the [README](../README.md).

- [Development](#development)
- [Building the installers](#building-the-installers)
- [Signing on macOS](#signing-on-macos)
- [How a recording is processed](#how-a-recording-is-processed)
- [Summary services](#summary-services)
- [Templates](#templates)
- [Live transcription](#live-transcription)
- [Telling voices apart](#telling-voices-apart)
- [Files on disk](#files-on-disk)
- [Importing from other apps](#importing-from-other-apps)
- [Troubleshooting](#troubleshooting)

## Development

Electron, React, TypeScript and Tailwind. You need Node.js 22.12 or later.

```bash
npm install
npm run native:mac       # system audio helper, macOS only (needs Xcode's command line tools)
npm run dev
```

To transcribe in development, the app needs `whisper-cli`. Either install it (`brew install whisper-cpp`) or compile the bundled one with `npm run native:whisper`, which needs git, CMake and a C++ compiler. It looks for it in this order: the path in Settings, `resources/bin`, then the `PATH`.

Point these variables at temporary folders to try things without touching your own data:

| Variable | Replaces |
| --- | --- |
| `MEMODILLO_VAULT` | the projects folder |
| `MEMODILLO_USER_DATA` | settings, models and logs |

### Tests

```bash
npm run typecheck
npm test                   # no prerequisites
npm run test:integration   # real whisper.cpp and Ollama on synthetic Italian speech (macOS)
npm run smoke -- <path to the packaged executable>
```

`smoke` starts a packaged app on empty folders and checks that the window draws, data reaches the disk and the bundled whisper runs. Add `--without-whisper` when it was not compiled.

### Languages

Texts are written in Italian where they are used, wrapped in `t('…')`, and the Italian doubles as the key of the English in `src/shared/locales/en.ts`. Texts kept in constants are marked with `msg('…')` and go through `t` where they are shown. `npm test` fails when a text has no English, or an English is no longer used.

The choice is `interfaceLanguage` in `settings.json`:

- settings from before it existed mean Italian;
- on Windows the installer writes its choice to `resources/language` (`build/installer.nsh`), read when there are no settings yet;
- otherwise the app opens in English and asks.

The files on disk do not depend on it: folders and the usual states (`Da fare`, `In corso`, `In attesa`, `Fatto`) keep their Italian names and are translated on screen. Summaries follow the language of the conversation.

### Source map

| Path | Contents |
| --- | --- |
| `src/main/vault.ts` | projects, tasks, notes and recordings as files |
| `src/main/importers.ts` | import from other apps |
| `src/main/recorder.ts` | recording session, channel alignment |
| `src/main/sysaudio.ts` | system audio on each platform |
| `src/main/whisper.ts` | finding and running whisper.cpp, models |
| `src/main/transcript.ts` | from whisper's output to a dialogue |
| `src/main/pipeline.ts` | recording → transcript → summary |
| `src/main/diarization.ts` | telling remote voices apart |
| `src/shared/i18n.ts` | language of the interface |
| `src/shared/` | types and rules used by both sides |
| `src/renderer/src/components/workspace/` | board, notes, projects |
| `native/macos/` | ScreenCaptureKit helper in Swift |

## Building the installers

On GitHub, the *Build the installers* workflow builds and starts the app on macOS, Windows and Linux. Run it by hand to get the files as artifacts. Pushing a `v*` tag also creates a draft release, to be checked and published by hand.

Locally, each system builds its own:

```bash
npm run native:whisper   # optional: bundles whisper.cpp
npm run dist:mac
npm run dist:win
npm run dist:linux
```

Files land in `dist/`. The bundled whisper uses Metal on macOS and the CPU on Windows and Linux. For a GPU build, install one and set its path in Settings.

## Signing on macOS

macOS ties the recording permission to the app's signature. With an ad-hoc signature every build looks like a different app: the permission stops applying, even though its switch still looks on.

`npm run dist:mac` avoids this by creating a self-signed certificate, `Memodillo Local Signing`, in your login keychain. Permissions then survive rebuilds. It is local to your Mac and can be deleted from Keychain Access at any time. Authorize it once, with your Mac's password:

```bash
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -l "Memodillo Local Signing" ~/Library/Keychains/login.keychain-db
```

The files built on GitHub are signed ad hoc, so after an update you may need to grant the permissions again.

## How a recording is processed

```
microphone ─────► me.wav ───► whisper ─┐
                                       ├─► dialogue ─► summary
system audio ───► them.wav ─► whisper ─┘
```

| System | Where system audio comes from |
| --- | --- |
| macOS | ScreenCaptureKit, through a native helper |
| Windows | Chromium's loopback capture |
| Linux | `parec`, on the monitor of the audio output (PulseAudio or PipeWire) |

- **Two channels.** Your voice and the others' are recorded and transcribed separately, so the summary knows who said what.
- **One format.** Everything is 16 kHz mono PCM, which is what whisper.cpp expects.
- **Alignment.** Each channel is padded with silence for its own start delay, so both share the same zero.
- **Turn placement.** whisper reports where segments begin and end, not where speech does. Each segment is snapped to an energy profile recorded with the audio, which also discards sentences whisper invents over silence.
- **Long calls.** A transcript too long for the model is split between turns, summarized in parts and then merged.
- **Storage.** Once saved, audio is converted to Opus at 24 kbps, about a ninth of the original size.

Notes you take during the call are a source for the summary, on a par with the transcript.

## Summary services

Transcription is always local. The summary is written by a service you set up in Settings:

| Type | Use it for | Needs |
| --- | --- | --- |
| Ollama | this computer, or another on your network | address, model |
| OpenAI-compatible | OpenRouter, LM Studio, llama.cpp server, vLLM… | address, model, a key if required |
| Anthropic API | Claude, pay as you go | API key, model |
| Claude Code | Claude with your own subscription | the `claude` command, signed in |

The app tells you when a service sends the transcript off your computer. API keys are encrypted with the system keychain. On Linux without a keyring they cannot be, and are stored in a file only your user can read.

## Templates

The kind of conversation decides the sections of the summary: meeting, training or demo, job interview, one-to-one, sales call. Add your own in `src/shared/templates.ts`.

## Live transcription

Experimental and off by default. It shows the text while people speak, using `whisper-server`. It runs alongside your video call, so without a GPU pick a small model for it.

## Telling voices apart

Experimental and off by default. When several people are on the other side, [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) can separate their voices, and you name them afterwards. Download its two models (74 MB) in Settings and enter the exact number of people before recording. It has not been verified on real calls with several people.

## Files on disk

Projects live in `Documents/Memodillo`, or in the folder chosen in Settings:

```
<project>/
  .progetto.json                 id, boards and order of the notes
  Appunti/<title>.md
  Task/<title>.md
  Registrazioni/<title>/
    registrazione.json           details
    riassunto.md                 summary
    trascrizione.json            transcript
    audio.webm
Senza progetto/                  items without a project
```

These files are the only copy of your data, and the app reads them again whenever its window gets focus. Notes and tasks keep their details in YAML front matter.

A task names its column in `stato` and its board in `board`, which is left out for the first board of a project. Column names are free, but each has a `kind` (`todo`, `doing`, `waiting` or `done`) that drives counts, reminders and the view across all projects. Renaming a column in the app updates its tasks, and the old name is kept in `was` so that files not updated yet are still understood. A name the app does not know falls back to a column of the closest kind. The rules are in `src/shared/boards.ts`.

Settings, models, logs and recordings in progress are kept apart:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/Memodillo` |
| Windows | `%APPDATA%\Memodillo` |
| Linux | `~/.config/Memodillo` |

## Importing from other apps

Settings can import from NoteBro, Piece of Paper and Aspetta cosa dovevo Fare?, the three apps Memodillo grew out of. Data is copied, never moved, and importing twice adds nothing.

## Troubleshooting

**"Nessun parlato riconosciuto" (no speech recognized).** The level bars should move while recording. If the other side's stays still, the permission is missing on macOS, or nothing is playing.

**System audio stays silent on macOS.** `logs/memodillo.log` holds the exact answer from macOS. If it says the permission is denied while System Settings shows it as granted, it belongs to another copy of the app: remove every Memodillo entry from the list and add `/Applications/Memodillo.app` again.

**Self-test on macOS.** Run this and restart the app: it tries a capture and writes the outcome to the log.

```bash
touch "$HOME/Library/Application Support/Memodillo/selftest"
```

**The AppImage does not open on Linux.** Some distributions block the sandbox Chromium relies on. The `.deb` is the better choice where you can use it.

**Voices are mixed up.** Check the number of people you entered. When in doubt, leave voice separation off.
