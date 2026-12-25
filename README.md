# avatar-base: a live avatar for voice AI

**English** · [Русский](README.ru.md)

Voice assistants can talk, but they have no face. This program gives them one: a drawn character that stands on top of your Windows desktop, moves its lips to the voice, looks at you, nods, and changes its expression to match what is being said.

It works with ChatGPT voice calls out of the box. You can also connect it to another app or to your own AI.

![The sample character in a conversation](docs/demo.gif)

> **This is a base to build on, not a finished product.** It works, but it is not complete, and neither is the emotion recognition: some feelings are missed or mixed up. Take it, change it, finish it your way.

> **About languages.** Lips, gaze and nods work with any language. Emotions are recognized from **Russian** speech only. [How to add another language](docs/how-it-works.md#another-language).

- [About the project](#about-the-project)
- [Not just ChatGPT](#not-just-chatgpt)
- [What it does](#what-it-does)
- [Getting started](#getting-started)
- [Emotions](#emotions)
- [Your own character](#your-own-character)
- [What you can change](#what-you-can-change)
- [What is missing and what you could add](#what-is-missing-and-what-you-could-add)
- [What comes next](#what-comes-next)
- [Privacy](#privacy)
- [Building it yourself](#building-it-yourself)

## About the project

You talk to an AI by voice, as usual. A character stands at the bottom of your screen. When the assistant speaks, the character speaks with it. When you speak, it listens and nods. If the assistant is happy for you, the character smiles. If it feels for you, the brows go up in the middle. If it has doubts, one brow lifts. Between calls the character breathes, blinks and follows your mouse.

It started as a face for one particular assistant in ChatGPT. Then it turned out that almost nothing in it is specific: the lips, the gaze and the movement do not care which AI is talking or who is drawn. So the base was separated from that character and published for everyone.

**Who it is for:**

- people who talk to an AI a lot and want to see who they are talking to;
- people who build their own assistant and need a face for it;
- artists who want to bring a drawing to life without animating it frame by frame;
- anyone who wants to make a stream character or a VTuber app and not start from zero;
- anyone curious how lip sync and emotion recognition can run on a weak computer.

**What it is made of.** These are separate parts, and you can replace any of them:

| Part | What it does |
|---|---|
| Hearing | takes the voice of one app, notices when a call starts and ends |
| Lips | a small network of our own turns sound into mouth shapes |
| Words | Vosk recognizes Russian speech offline |
| Emotions | our own network and rules pick one of six expressions |
| Behavior | gaze, blinking, nods, thinking, breathing |
| Drawing | 20 layers that the program turns and bends by itself |

Everything runs on an ordinary laptop: no powerful graphics card, no paid services, and no conversations sent to the internet.

## Not just ChatGPT

ChatGPT is only the first one it learned to listen to. The program is not tied to it. Here is what you can connect:

| Connect to | What you need to do | Status |
|---|---|---|
| **ChatGPT for Windows** | nothing, it works right away | done |
| **Another voice assistant** | [change three lines](docs/how-it-works.md#another-app-instead-of-chatgpt) and rebuild | switching tested with a stand-in app, not yet with other assistants |
| **A calling app**, as a face for the other person | the same | the same |
| **Your own AI on this computer** | it [sends the feeling](docs/how-it-works.md#let-your-own-ai-drive-the-face) itself with a command, over MCP or UDP | done and tested |
| **Your own voice**, for VTubers | [add](docs/how-it-works.md#a-vtuber-app) a microphone and a camera | not done |

Any Windows app will do if it speaks and turns the microphone on: the microphone is how the avatar knows that a conversation is going on.

## What it does

- **Lips follow the voice.** It takes sound from one app only, ChatGPT by default, and only during a conversation.
- **Six expressions:** calm, joy, sympathy, surprise, teasing, doubt. The feeling comes from the assistant's words.
- **It behaves like it is alive:** it blinks, breathes, follows the mouse, listens while you speak and thinks before it answers. The hair and the ribbon sway.
- **It stays out of the way:** clicks next to the character go to the programs under it.
- **It is free and works offline.** The avatar itself downloads nothing and sends nothing.
- **It can be replaced entirely:** the character is 20 pictures in a folder.

## Getting started

You need Windows 11 and the ChatGPT app for Windows with voice mode.

1. Open [**Releases**](../../releases/latest) and download `avatar-base-….zip`.
2. Unpack it into any folder. It will not run from inside the archive.
3. Double-click **avatar.exe**. The character appears at the bottom of the screen, above the taskbar.
4. Start a voice call in ChatGPT. The avatar comes alive by itself.

**If you do not speak Russian with your assistant,** delete the `vosk` folder next to `avatar.exe`. The program listens for Russian words, so with any other language the expressions would be random. Without the folder you still get lips, gaze and nods.

On the first start Windows may warn you about an unknown publisher: the program has no paid signature. If you do not trust the ready-made file, [build it yourself](docs/how-it-works.md#building).

| To do this | Click here |
|---|---|
| Open ChatGPT | double-click the character |
| Move it | hold the left button and drag sideways |
| Change the size, show it from the shoulders or the waist up | right-click the character, "Size" or "View" |
| Fix lips that are early or late | right-click, "Lip timing" |
| Hide it and bring it back | click its icon near the clock; if you do not see it, click the `^` arrow |
| Turn it off | right-click, "Quit" |

The menu is in Russian on a Russian Windows and in English everywhere else.

**If something does not work:**

- *You do not see the character.* Click its icon near the clock.
- *It does not notice the call.* Call from the ChatGPT app, not from the browser. If your app is installed under a different name, you need to [set it in the code](docs/how-it-works.md#another-app-instead-of-chatgpt).
- *The lips move but there are no emotions.* Check that the `vosk` folder is next to `avatar.exe`.

## Emotions

![The expressions of the sample character](docs/faces.png)

The emotion recognition is our own work. The program listens to the assistant's words, a small network judges the meaning of the whole phrase, and a set of rules decides which face to show. The 1,246 training phrases, the training itself, the network's code and the rules were all made for this project. Only two parts are ready-made: an open base network for Russian (rubert-tiny2) and the speech recognition (Vosk).

**This part is not finished.** On new phrases it is right about 8 times out of 10. On a hard exam, where the feeling is often only hinted at, it is right 7 times out of 10. Surprise, teasing and irony are the weakest. Once in a while a smile slips through on a sad phrase. The program understands words only, not tone of voice, and it does not hear what you say.

The details, with numbers and examples of mistakes, are in [docs/feelings.md](docs/feelings.md). It also explains how to retrain the network with your own phrases.

## Your own character

The project comes with a simple sample so that everything works right away. You can replace it with your own picture, drawn by hand or made by an AI.

1. Fit the picture to the [template](docs/template.png).
2. Cut it into layers: hair, a face without a mouth, eyes, lashes, brows, clothes.
3. Put the layers into the `character` folder and run `python tools/pack.py`.

The program does the moving. An AI can cut the picture into layers and paint in what was hidden, but then the result depends on the model and on how accurate the layers are. How to draw it properly, which layers you need, how to fix mistakes, and what to ask an AI for: [docs/character.md](docs/character.md).

## What you can change

| What | How |
|---|---|
| **The character** | replace the pictures: [docs/character.md](docs/character.md) |
| **Who it speaks for** | another assistant, a calling app or your own AI: [Not just ChatGPT](#not-just-chatgpt) |
| **The personality** | how strong the smile, the brows and the nods are and how long a feeling lasts: the `MOODS` table in `ui/talk.js` |
| **How it understands feelings** | add your own phrases and retrain: [docs/feelings.md](docs/feelings.md#how-to-retrain-it) |
| **The language** | another speech model and other phrases: [docs/how-it-works.md](docs/how-it-works.md#another-language) |
| **The purpose** | for example, make a VTuber app: [what is missing](docs/how-it-works.md#a-vtuber-app) |

## What is missing and what you could add

**Emotions**
- [ ] understand tone of voice, not just words;
- [ ] get better at irony, surprise, and sadness without sad words;
- [ ] take into account what the person says;
- [ ] more expressions: anger, fear, embarrassment, tiredness;
- [ ] measure the accuracy on many voices: so far the numbers come from a Windows training voice only.

**Character**
- [ ] arms and gestures: for now the head, the face, the hair and a little of the body move;
- [ ] change clothes or the character from the menu, without rebuilding;
- [ ] any face proportions: for now the picture has to fit the template;
- [ ] cut a picture into layers automatically.

**Program**
- [ ] choose the app to listen to in the menu, not in the code;
- [ ] test it with other voice assistants, so far only ChatGPT has been tested;
- [ ] support assistants that speak without turning the microphone on;
- [ ] languages other than Russian for emotions;
- [ ] a camera and a microphone for VTubers, output to OBS;
- [ ] an installer, start with Windows, a signed program;
- [ ] Windows 10, macOS and Linux have not been tested; on macOS and Linux the sound and the window would have to be written from scratch.

**Known limits**
- It has not been tested in a call that lasts an hour or more.
- If the sound comes from speakers, the microphone may hear the assistant, and the avatar will sometimes be wrong about who is speaking.
- With wireless headphones the lips may be slightly off. You can adjust this in the menu.

## What comes next

No further work is planned in the near future. If the project turns out to be useful and there are questions, ideas and feedback, work may continue.

- A question, a bug or an idea goes to [Issues](../../issues), in English or in Russian.
- Made it better? Send your changes as a [pull request](../../pulls) or develop your own copy, the license allows it.
- Drew your own character or connected another AI? Tell us in Issues, it helps to see what should be finished first.

## Privacy

- Sound, words and feelings are not saved to disk and not sent anywhere. The avatar does not need the internet.
- The program hears the sound of one app only. From the microphone it takes just the volume level, to know when you are speaking.
- It saves the window settings and the browser engine's own files, all in the `data` folder next to the program.
- The window is drawn by WebView2, a part of Windows. It follows Microsoft's rules.

ChatGPT, or whichever assistant you use, follows its own rules, and the avatar does not change them.

## Building it yourself

The program is written in Rust (Tauri 2) and JavaScript (WebGL2), the tools are in Python. You need Rust, the `vosk` folder from the archive and one command:

```powershell
cargo build --release
```

How it is built inside, how to connect another app and how to run the tests: [docs/how-it-works.md](docs/how-it-works.md).

On a laptop with 8 GB of memory and integrated graphics it takes about 130 MB of memory and 2% of the CPU at rest, and about 400 MB and 5% during a conversation.

## License

The code, the sample character and the training phrases are under the [MIT License](LICENSE): use, change and share them, commercially too. Third-party parts and their terms are listed in [THIRD-PARTY.md](THIRD-PARTY.md).

This project was made by a person together with AI assistants. It is not affiliated with OpenAI.
