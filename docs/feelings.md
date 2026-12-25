# How the program understands feelings

**English** · [Русский](ru/feelings.md)

> This part is **not finished**. It works and you can see it on the face, but it misses or mixes up some feelings. Below are honest numbers and what could be improved.

It works for Russian speech. For other languages see [Another language](how-it-works.md#another-language).

## From the voice to the face

| Step | What happens | How long it takes |
|---|---|---|
| 1. Hearing | Vosk recognizes the assistant's Russian speech | a word is ready in 0.2 to 0.45 s |
| 2. The whole thought | sentences spoken one after another are joined: up to 30 words, pauses up to 1.2 s | at once |
| 3. Meaning | the network reads the whole phrase and gives six scores | about 6 ms |
| 4. Decision | rules decide whether to show the feeling and how strongly | at once |
| 5. The face | brows, eyes, mouth and the tilt of the head change smoothly | about half a second |

The network changes its mind with every new word. The right feeling appears on average 2.2 s after the phrase begins.

## What is ours and what is ready-made

**Ours:** 1,246 training phrases, the training (`tools/teach_feel.py`), the network's code in Rust without third-party libraries (`src/feel.rs`), 766 cue words and the decision rules (`ui/feel.js`), the expressions (`ui/talk.js`).

**Ready-made:** [rubert-tiny2](https://huggingface.co/cointegrated/rubert-tiny2), a small open network that understands Russian words but knows nothing about feelings. And Vosk, which turns sound into text.

## Inside the network

1. Every word becomes a set of 312 numbers. Words with close meanings have similar numbers.
2. Three layers refine the meaning of a word by its neighbors: "sorry" in "I'm so sorry you broke up" and in "I'm not sorry" are different things to the network.
3. The result is a fingerprint of the phrase: 1,872 numbers about its meaning.
4. Our own head turns the fingerprint into six scores: calm, joy, sympathy, surprise, teasing, doubt.
5. Words from a list ("so glad", "no way") add a hint, but the network decides.

It learned from phrases the way the program **hears** them, with recognition mistakes, and from unfinished phrases: 5,836 examples in all.

## The rules

- While the phrase is still being spoken, a feeling is shown from 50% confidence. At the end of a sentence 30% is enough, unless "calm" is clearly stronger.
- From 70% the feeling is shown at full strength, below that at half strength.
- If a phrase has at least 10% of sadness in it, there will be no smile. A smile at something sad is worse than a missed joy.
- A businesslike phrase calms the face down. Sympathy lasts 12 seconds, joy, teasing and doubt 6, surprise 2.5.
- While the person is speaking, the previous feeling fades. Only sympathy stays.

## Accuracy

590 phrases were played to the program as if they were being spoken. Each one was judged by a network trained without the set that phrase came from. 79% were right.

| Feeling | Right |
|---|---|
| Calm | 92% |
| Sympathy | 88% |
| Doubt | 87% |
| Joy | 75% |
| Teasing | 71% |
| Surprise | 60% |

Most mistakes mean that the face stayed calm. It is worse when a smile slips through on a sad phrase: that happened 2 times out of 95.

A separate exam checks the whole chain, from the voice to the face, on 75 phrases that nothing was tuned for:

| Phrases | Right |
|---|---|
| the feeling is named ("I'm so sorry") | 22 of 30 |
| the feeling is only hinted at ("lie down for a bit and don't play the hero, please") | 27 of 42 |
| long calm explanations | 3 of 3 |

There was one smile at a sad phrase in the exam. It is a known mistake and it is not fixed.

All the numbers come from a Windows training voice. The accuracy on real voices has not been measured.

## Live examples

The phrases were spoken in Russian, here is what they mean.

| Phrase | The network's scores | Face | Right? |
|---|---|---|---|
| You passed the exam! I'm so proud of you | joy 88% | joy | yes |
| I'm so sorry you two broke up | sympathy 89% | sympathy | yes |
| Wait, where is the receipt? Something is off here | doubt 98% | doubt | yes |
| What, he's married already? When did that happen? | surprise 44% | surprise, half strength | yes |
| Sure, the dishes washed themselves | teasing 46%, calm 43% | teasing, half strength | yes, barely |
| The meeting is tomorrow at ten, bring your passport | calm 85% | calm | yes |
| Wonderful, rain on moving day | calm 78%, teasing 8% | calm | no, this is irony |
| He said he was very glad, and left | calm 51%, joy 39% | joy, half strength | no, it is not the assistant who is glad |
| Grandma didn't recognize anyone again today | surprise 48% | surprise, half strength | no, this is sad |

## What it cannot do

- It hears words, not tone. A bitter "oh, great" will pass for joy.
- It catches hidden irony about half the time.
- It may take someone else's feeling ("he said he was very glad") for the assistant's own.
- It may miss sadness when there are no sad words.
- It does not hear what the person says, only the assistant. It does not learn from conversations.
- The training phrases are written in a female voice, which matters in Russian grammar. For a male voice it is worth adding your own.

## How to retrain it

You need Python with `numpy`, and Node.js.

1. Download `model.safetensors` and `vocab.txt` from the [rubert-tiny2 page](https://huggingface.co/cointegrated/rubert-tiny2/tree/main) and put them into `models/rubert/`.
2. Add phrases to `tools/teach_phrases.json`. Each one has four fields: `set` is the name of the set, for example `my`; `feel` is the feeling (`calm`, `joy`, `care`, `wow`, `sly` or `doubt`); `text` is the phrase; `heard` is how the program hears it as it is being spoken, you can leave it as `[]`.
3. Run `python tools/teach_feel.py`. Training takes about a minute and a half on an ordinary laptop and writes `vosk/feel.bin` and `ui/hint.js`.
4. Build the program. The `vosk` folder should be [linked next to it](how-it-works.md#building), then the new `feel.bin` is picked up by itself.
5. Check it: `python tools/teach_feel.py --verify`, then `python tools/hear.py closed`.

The phrases marked `closed` in `tools/phrases.json` are the exam. Do not use them for training and do not tune the rules to them, or the number will look better while the face does not.

## What to try next

- Add phrases for surprise and teasing, they are recognized worst of all.
- Take tone into account: the program already measures the pitch bands and loudness of the voice for the lips (`src/voice.rs`).
- Train the base network itself, not just the head. It is more accurate, but it takes longer and needs a graphics card.
- Build an exam from real conversations instead of phrases read by a training voice.
