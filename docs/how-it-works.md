# How it works and how to make it yours

**English** · [Русский](ru/how-it-works.md)

## What happens during a conversation

```mermaid
flowchart LR
  A[The calling app<br>ChatGPT by default] -->|voice| B[src/sound.rs]
  B --> C[src/voice.rs<br>mouth shape]
  B --> D[src/words.rs<br>words, Vosk]
  D --> E[src/feel.rs<br>feelings network]
  M[Microphone<br>volume level only] --> T
  C --> T[ui/talk.js, ui/life.js<br>behavior]
  E --> J[ui/feel.js<br>decision] --> T
  F[face.exe<br>a sign from your AI] --> T
  T --> R[ui/rig.js, ui/mouth.js<br>drawing]
```

1. Windows remembers which app has turned the microphone on. That record tells the avatar that a call has started.
2. The program takes the sound of one app, not of the whole computer. Music and games do not get in the way.
3. A small network turns the sound into a mouth shape. This takes about 30 ms.
4. During a call a second process runs, `avatar.exe --words`. It recognizes Russian speech and scores the feeling of the phrase. After the call it closes and frees the memory.
5. The microphone's volume level tells the program that the person is speaking. The program never gets the microphone's sound itself.
6. A page in a transparent window (WebView2, WebGL2) puts everything together and draws the character.

## What is where

| File | What it is responsible for |
|---|---|
| `src/main.rs` | the window on top of the screen, the menu, the icon near the clock, the mouse, the settings |
| `src/sound.rs` | another app's sound, the start and end of a call, headphones, the microphone level |
| `src/voice.rs`, `voice.json` | sound → how open and how wide the mouth is |
| `src/words.rs` | the second process: sound → words → feeling scores |
| `src/feel.rs` | the feelings network |
| `src/face.rs`, `face_tool.rs` | `face.exe`: another program controls the face |
| `ui/rig.js` | the drawing: layers, turning the head, eyelids, hair |
| `ui/mouth.js` | the mouth |
| `ui/life.js` | gaze, blinking, breathing, hair springs |
| `ui/talk.js` | who is speaking, nods, thinking, the strength of every feeling, `MOODS` |
| `ui/feel.js`, `hint.js` | which feeling to show, and 766 cue words |
| `character/` | the character's layers, see [character.md](character.md) |
| `tools/` | preparing a character, training the networks, tests |

## Building

You need Windows 11, [Rust](https://rustup.rs) (the MSVC version, the installer will offer the C++ build tools) and WebView2, which is already part of Windows 11.

```powershell
cargo build --release
```

The programs appear in `target/release`: `avatar.exe`, `face.exe` and `sound-check.exe`. The `ui/` folder is built into `avatar.exe`, so you need to rebuild after any change to the page or the character.

The program needs the `vosk` folder with the speech recognition and the feelings network. The easiest way is to take it from the ready-made archive in Releases. Put it into the root of the project and make a link next to the program, you only need to do this once:

```powershell
cmd /c mklink /J target\release\vosk vosk
```

You can also put this folder together yourself:

| What goes into `vosk/` | Where to get it |
|---|---|
| `libvosk.dll` and the three libraries next to it | `vosk-win64-0.3.45.zip` from the [Vosk page](https://github.com/alphacep/vosk-api/releases/tag/v0.3.45) |
| `model/` | [vosk-model-small-ru-0.22](https://alphacephei.com/vosk/models), the contents of the archive |
| `feel.bin` | `python tools/teach_feel.py`, see [feelings.md](feelings.md) |

The program also works without the `vosk` folder: the lips, the gaze and the nods stay, but there are no emotions from words. If only `feel.bin` is missing, feelings are looked up in the word list, which is noticeably worse.

The settings are in the `data` folder next to the program. To reset them, close the avatar and delete that folder. To remove the program from your computer, delete its folder: it writes nothing to the system.

## Another app instead of ChatGPT

For now the avatar listens to a voice call in the ChatGPT app for Windows. To listen to another app, change three lines at the top of `src/sound.rs` and rebuild:

```rust
pub const APP_EXE: &str = "MyAssistant.exe";
pub const APP_MIC: &str = r"NonPackaged\C:#Program Files#MyAssistant#MyAssistant.exe";
pub const APP_OPEN: &str = r"C:\Program Files\MyAssistant\MyAssistant.exe";
```

It has been tested with the ChatGPT app whose package is called `OpenAI.Codex_2p2nqsd0c76g0`. If yours is installed under another name, the avatar will not notice the call: find the name with the command below and change `APP_MIC` and `APP_OPEN`.

- `APP_EXE` is the file name of the app whose voice to listen to.
- `APP_MIC` is the name under which Windows remembers the app's access to the microphone. For ordinary programs it is `NonPackaged\` and the full path with `#` instead of `\`. For Microsoft Store apps it is the package name.
- `APP_OPEN` is what to open when you double-click the avatar.

This command shows the exact name for `APP_MIC`. Turn the microphone on in that app once before you run it:

```powershell
Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone' -Recurse | Select-Object -ExpandProperty Name
```

**The limit:** the app has to turn the microphone on, otherwise the avatar does not know that there is a conversation. For apps that only speak, this condition has to be extended in `src/sound.rs`, in the function `call`.

**What has been tested:** an ordinary media player was put in place of ChatGPT. The avatar started listening to it when the microphone record appeared and stopped when it was gone. The record itself was set by hand in this test. The base has not been tested with real assistants other than ChatGPT yet. If you try one, tell us in Issues how it went.

## Let your own AI drive the face

If your AI knows what it feels, there is no need to guess from the words. It can send the feeling directly. You can use `joy`, `care` (sympathy), `wow` (surprise), `sly` (teasing), `doubt` and `calm`.

**With a command:**

```powershell
.\face.exe joy
```

The answer `shown on screen` comes only when the face has really changed.

**Over MCP.** Without arguments `face.exe` works as an MCP server (stdio) with one tool, `show_feeling`. An example for programs that use an `mcpServers` file:

```json
{ "mcpServers": { "avatar": { "command": "C:\\path\\face.exe" } } }
```

**Directly.** Send the name of the feeling over UDP to `127.0.0.1:47611`. The answer is `shown`, or `hidden` if the avatar is hidden.

A feeling that was sent is stronger than words: until the end of this call the avatar stops guessing by itself. The port is open only to programs on the same computer.

We tried to drive the face from a cloud assistant. The commands get through, but they arrive a few seconds before or after the voice, so in a live call guessing from the words works better. For your own AI that runs on your computer, a direct sign is more convenient.

The lips still follow the voice. To make them work, set the app your AI speaks from in the [three lines](#another-app-instead-of-chatgpt).

## A VTuber app

You can make that from this base too. A live drawing, lips that follow a voice, emotions, a transparent window and your own layered character are already here. Three things are missing:

- **A camera.** The program would have to track the person's head, gaze and blinking and pass them to `ui/life.js` instead of the character's own behavior. MediaPipe Face Landmarker, for example, can do the tracking.
- **Your own microphone.** For now the lips follow another app's voice. It needs a version of `src/sound.rs` that takes the sound from the microphone.
- **Output to OBS.** Capturing the transparent window in OBS has not been tested.

## Another language

The lips hardly depend on the language: the network learned from Russian and English voices. Gaze and nods do not depend on it at all. Emotions do. To move them to another language, replace three things:

1. **The speech model.** Take a [Vosk model](https://alphacephei.com/vosk/models) for your language and put it into `vosk/model`.
2. **The feelings network.** Take a small BERT-like network for your language, write or translate the phrases in `tools/teach_phrases.json` and train it with `tools/teach_feel.py`. The code expects three layers of 312 numbers and a WordPiece vocabulary like the one in rubert-tiny2. For a network of another size, change the sizes in `src/feel.rs` and `tools/teach_feel.py`.
3. **The cue words** in `ui/feel.js`. The code around them keeps only Russian letters (`а-я`), so change that too.

Until then, delete the `vosk` folder next to `avatar.exe` when you talk in another language. Otherwise the program will look for Russian words in it, and the expressions will be random.

## Tests

```powershell
node tools/life.test.mjs                 # behavior: gaze, blinking, mouth, conversation
python tools/faces.py faces.png          # what every feeling looks like
python tools/teach.py --verify           # lips: the program calculates the same as the training
python tools/teach_feel.py --verify      # feelings: the same
python tools/hear.py closed              # the whole chain: voice, words, feeling
```

`hear.py` needs the Russian Windows voice "Microsoft Irina Desktop". It does not say anything out loud.

You can also test a conversation without a call. Build the program with `--features fake-call` and put the path to a voice recording into the `AVATAR_CALL` variable (16 kHz, 16 bit, mono, no header). Then build it again without that option.
