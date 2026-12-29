<div align="center">
  <img src="docs/images/icon.png" width="112" alt="">
  <h1>Memodillo</h1>
  <p><b>Record your calls, take notes and track what's next, all in one project folder.</b></p>
  <p>
    <a href="https://github.com/Daniel180402/Memodillo/releases/latest"><b>Download</b></a> ·
    <a href="#get-started">Get started</a> ·
    <a href="docs/TECHNICAL.md">Technical docs</a>
  </p>
</div>

![The Memodillo board, with tasks from three projects](docs/images/board.png)

## What it does

- **Records calls and meetings**, both your microphone and the computer's audio, then writes the transcript and a summary.
- **Keeps your tasks on boards**, and shows which ones have been waiting too long. A project can have several boards, each with its own columns. Link a recording to a task in one click.
- **Holds your notes**, written in Markdown and saved as you type.
- **Groups everything by project.** Each project is a normal folder of Markdown files, which you can also open in Obsidian.

Recording and transcription happen on your computer. So does the summary, unless you choose an online service for it.

The app speaks **English and Italian**. On Windows you choose in the installer, elsewhere the first time you open it. You can change it later in Settings.

## Download

| Your computer | File | Status |
| --- | --- | --- |
| Mac with Apple chip (M1 or later) | [Memodillo-mac-arm64.dmg](https://github.com/Daniel180402/Memodillo/releases/latest/download/Memodillo-mac-arm64.dmg) | Tested |
| Mac with Intel chip | [Memodillo-mac-x64.dmg](https://github.com/Daniel180402/Memodillo/releases/latest/download/Memodillo-mac-x64.dmg) | Experimental |
| Windows 10 or 11 | [Memodillo-windows-setup.exe](https://github.com/Daniel180402/Memodillo/releases/latest/download/Memodillo-windows-setup.exe) | Experimental |
| Ubuntu or Debian | [Memodillo-linux.deb](https://github.com/Daniel180402/Memodillo/releases/latest/download/Memodillo-linux.deb) | Experimental |
| Other Linux | [Memodillo-linux.AppImage](https://github.com/Daniel180402/Memodillo/releases/latest/download/Memodillo-linux.AppImage) | Experimental |

*Experimental* means the app is built and started automatically on that system, but nobody has recorded a real call on it yet. If you try it, [tell us how it went](https://github.com/Daniel180402/Memodillo/issues).

## Get started

### 1. Install Memodillo

**Mac**

1. Open the `.dmg` and drag Memodillo into Applications.
2. Open it. macOS blocks it the first time, because the app is not notarized by Apple.
3. Go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

**Windows**

1. Run the installer and choose the language.
2. If SmartScreen appears, click **More info → Run anyway**.

**Linux**

- Ubuntu or Debian: `sudo apt install ./Memodillo-linux.deb`
- Others: `chmod +x Memodillo-linux.AppImage`, then open it. Recording the computer's audio needs `parec`, usually in the `pulseaudio-utils` or `libpulse` package.

### 2. Install Ollama

Memodillo uses [Ollama](https://ollama.com/download) to write summaries on your computer. Install it and leave it running.

You can skip this step if you only want tasks and notes, or if you prefer an online service for summaries.

### 3. Download the two models

Open **Impostazioni** (Settings) in Memodillo:

1. Under **Trascrizione**, click **Scarica** (Download) next to `small`. It takes 488 MB.
2. Under **Scarica un modello Ollama**, type `qwen2.5:7b` and click **Scarica**. It takes about 5 GB.

### 4. Record

Click **Nuova registrazione** (New recording). When you stop, pick a project, link a task if you like, and save.

On a Mac you will be asked for two permissions: **Microphone** and **Screen & System Audio Recording**. macOS puts the computer's audio under screen recording, but Memodillo never saves your screen. Restart the app after granting the second one.

> **Tip:** wear headphones. The two sides of the call stay cleanly separated.

## Where your data lives

In `Documents/Memodillo`, one folder per project:

```
Documents/Memodillo/
└── My project/
    ├── Appunti/          notes
    ├── Task/             tasks
    └── Registrazioni/    recordings: audio, transcript, summary
```

Copy it, back it up or sync it like any other folder. Deleted items go to the system trash.

## Something not working?

| Problem | Try this |
| --- | --- |
| The other person's voice is missing | On a Mac, check the Screen & System Audio Recording permission, then restart the app |
| The summary fails | Make sure Ollama is running: **Impostazioni → Avvia Ollama** starts it |
| The transcript is inaccurate | Download a larger model, such as `large-v3-turbo` |
| The summary is in the wrong language | Choose the call's language before recording |

More answers are in the [technical docs](docs/TECHNICAL.md#troubleshooting).

## Build it yourself

You need [Node.js](https://nodejs.org) 22.12 or later.

```bash
git clone https://github.com/Daniel180402/Memodillo.git
cd Memodillo
npm install
npm run native:mac   # macOS only
npm run dev
```

Installers, tests and how it all works: [technical docs](docs/TECHNICAL.md).
