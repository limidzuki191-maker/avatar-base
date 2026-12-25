# Teaches the program to tell mouth shape from sound. Windows voices read text into memory (nothing plays aloud) and report
# sound marks; from them a small network learns to turn the frequency bands of src/voice.rs into mouth opening and width.
# teach.py: train and write src/voice.json; teach.py --verify: after a build, check the program against this math.
import json
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np

APP = Path(__file__).resolve().parent.parent
CHECK = APP / "target/release/sound-check.exe"
BANDS = 16
VOICES = [("Irina", 0), ("Irina", 2), ("Irina", -2), ("Zira", 0), ("Zira", 1), ("David", 0), ("David", 1)]
# Windows sound mark → mouth opening and width; None: the lips are getting ready for the neighboring vowel
SHAPE = {0: (0, 0), 1: (.42, .1), 2: (.8, .1), 3: (.55, -.6), 4: (.5, .5), 5: (.35, -.2), 6: (.25, .9), 7: (.3, -1), 8: (.5, -.7),
         9: (.6, -.2), 10: (.5, -.4), 11: (.6, .3), 12: (.25, None), 13: (.22, None), 14: (.25, None), 15: (.13, None),
         16: (.18, -.4), 17: (.2, None), 18: (.06, None), 19: (.18, None), 20: (.22, None), 21: (0, None)}
A, O, U, I, MBP = 2, 3, 7, 6, 21
RU = """Привет! Рада тебя слышать. Как прошёл твой день? Расскажи по порядку, я никуда не спешу.
Мама мыла раму, а папа купил маленький белый парус. Утро было тихое, и море почти не шумело.
Я думаю, что ты прав только наполовину. Давай проверим факты, а потом поспорим.
Вот что мне кажется странным: окно открыто, а дождя на полу нет. Значит, его открыли недавно.
Ух ты, какая находка! Покажи поближе. Это старая монета, и на ней виден профиль короля.
Не торопись. Сделай глубокий вдох, выпей воды и попробуй ещё раз с самого начала.
Знаешь, мне нравится, как ты споришь. Но убедить меня будет непросто, приготовь хорошие доводы.
Осенью в городе пахнет мокрыми листьями, кофе и дымом. Я люблю гулять в такую погоду.
Если хочешь, я помогу составить план. Сначала самое важное, потом мелочи, а отдых обязательно.
Почему бы и нет? Попробовать стоит. В худшем случае мы узнаем что-то новое.
Уютная комната, тёплый плед, чашка чая и хорошая книга. Что ещё нужно для вечера?
Мой ответ будет коротким: нет. А теперь объясню почему, и ты сам решишь, согласен ли.
Электричка ушла в пять, а мы опоздали на две минуты. Обидно, но зато увидели красивый закат.
Можно я скажу честно? Идея смелая, но без проверки она развалится от первого вопроса.
Бабушка пекла пироги с вишней, и по дому плыл такой запах, что невозможно было усидеть на месте.
Физика простая: чем выше скорость, тем длиннее тормозной путь. Поэтому не гони.
Тише, слышишь? Кто-то поднимается по лестнице. Шаги лёгкие, уверенные, это не сосед.
Поздравляю! Ты долго шёл к этому, и у тебя получилось. Я очень за тебя рада.
Объясни мне эту шутку. Хотя подожди, я поняла. Она ужасная, но я всё равно улыбнулась.
Завтра обещают снег и ветер. Надень шапку, возьми перчатки и не забудь ключи.
Ум, упорство и удача работают вместе. Если чего-то одного мало, добавь остального побольше.
Эхо повторило его слова, и у озера снова стало тихо. Только утка изредка крякала в камышах.
Хорошо, договорились. Я запомню и напомню тебе об этом в пятницу утром.
Ой, прости, перебила. Продолжай, пожалуйста, это была самая интересная часть истории."""
EN = """Hello there! How was your day? Tell me everything, I am in no hurry at all.
I think you are only half right. Let us check the facts first, and argue later.
The window was open, but the floor was dry. So somebody opened it a moment ago.
Please take a deep breath, drink some water, and try again from the very beginning.
My answer is short: no. Now I will explain why, and you can decide for yourself.
Warm room, good book, a cup of tea. What more could anybody want for the evening?
You worked on this for a long time, and you finally made it. I am really proud of you.
Oh, sorry, I interrupted you. Go on, that was the most interesting part of the story.
Bob put the blue map above the piano and moved the big box from the front of the room.
Who knew that such a small tool could do so much? We should use it more often."""

SPEAK = r"""Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Speech.Synthesis; using System.Speech.AudioFormat;
public static class Make { public static void Run(string voice, string text, int rate, string file) {
  var marks = new StringBuilder();
  using (var s = new SpeechSynthesizer()) using (var m = new MemoryStream()) {
    s.SelectVoice(voice); s.Rate = rate; s.SetOutputToAudioStream(m, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
    s.VisemeReached += (o, e) => marks.Append(((int)e.AudioPosition.TotalMilliseconds) + " " + e.Viseme + "\n");
    s.Speak(text); File.WriteAllBytes(file + ".raw", m.ToArray()); File.WriteAllText(file + ".txt", marks.ToString());
  } } }
'@
"""


def speech(folder):
    """Voices read text into files: 16 kHz audio and "millisecond sound_number" marks. Returns {(voice, rate): (bands, marks)}."""
    folder = Path(folder)
    for name, text in (("ru", RU), ("en", EN)):
        (folder / f"{name}.txt").write_text(text, "utf-8")
    lines = [f"[Make]::Run('Microsoft {v} Desktop', [IO.File]::ReadAllText('{folder / ('ru' if v == 'Irina' else 'en')}.txt'), {r}, '{folder / f'{v}{r}'}')"
             for v, r in VOICES]
    (folder / "speak.ps1").write_text(SPEAK + "\n".join(lines), "utf-8-sig")
    subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(folder / "speak.ps1")], check=True)
    out = {}
    for v, r in VOICES:
        text = subprocess.run([CHECK, "--raw", str(folder / f"{v}{r}.raw")], capture_output=True, text=True, check=True).stdout
        out[v, r] = np.array([line.split() for line in text.splitlines()], float), np.loadtxt(folder / f"{v}{r}.txt", dtype=int)
    return out


def tone_of(table):
    v = table[table[:, 0] > -45, 1:1 + BANDS]
    return (v - v.mean(1, keepdims=True)).mean(0)


def features(table, tone):
    """Same as Voice::push: loudness and voice color adapt on the fly; alongside, the difference from 30 ms earlier."""
    peak, tone, heard = -20.0, tone.copy(), 0
    out = np.zeros((len(table), BANDS + 1))
    out[:, BANDS] = -4.5
    for i, row in enumerate(table):
        level, b = row[0], row[1:1 + BANDS]
        if level < -60:
            continue
        peak = peak + (level - peak) * .2 if level > peak else max(peak - .01, -45)
        s = b - b.mean()
        if level > peak - 25:
            heard += 1
            tone = tone + (s - tone) / min(heard + 60, 1000)
        out[i, :BANDS] = (s - tone) / 10
        out[i, BANDS] = max((level - peak) / 10, -4.5)
    before = np.vstack([np.tile([[0.] * BANDS + [-4.5]], (3, 1)), out])[:len(out)]
    return np.hstack([out, out - before])


def target(marks, n):
    """Target mouth shape for every 10 ms; the middle of the analysis window lags its end by 16 ms."""
    t = np.arange(n) * 10 + 10 - 16
    v = marks[np.clip(np.searchsorted(marks[:, 0], t, "right") - 1, 0, len(marks) - 1), 1]
    known = np.array([SHAPE[x][1] is not None for x in v])
    wide = np.array([SHAPE[x][1] or 0. for x in v])
    wide = np.interp(np.arange(n), np.arange(n)[known], wide[known])
    soft = np.hanning(7)[1:-1] / np.hanning(7)[1:-1].sum()
    weight = np.c_[1 + 3 * (v == MBP) + (v == 0), np.where(known, 1., .3)]       # lips matter most on M, P, B
    return np.c_[np.convolve([SHAPE[x][0] for x in v], soft, "same"), np.convolve(wide, soft, "same")], weight


def train(x, y, weight, hidden=16, epochs=60, l2=1e-3):
    r = np.random.default_rng(1)
    mean, scale = x.mean(0), 1 / (x.std(0) + 1e-3)
    x = ((x - mean) * scale).astype(np.float32)
    net = [p.astype(np.float32) for p in (r.normal(0, 1 / np.sqrt(x.shape[1]), (hidden, x.shape[1])), np.zeros(hidden),
                                          r.normal(0, .3, (2, hidden)), np.zeros(2))]
    m, v, step = [np.zeros_like(p) for p in net], [np.zeros_like(p) for p in net], 0
    for e in range(epochs):
        rate = 3e-3 * (1 - e / epochs) + 1e-4
        for ix in np.array_split(r.permutation(len(x)), max(len(x) // 512, 1)):
            h = np.tanh(x[ix] @ net[0].T + net[1])
            o = np.tanh(h @ net[2].T + net[3])
            d = 2 * (o - y[ix]) * weight[ix] * (1 - o * o) / len(ix)
            dh = (d @ net[2]) * (1 - h * h)
            step += 1
            for p, g, a, b in zip(net, (dh.T @ x[ix] + l2 * net[0], dh.sum(0), d.T @ h + l2 * net[2], d.sum(0)), m, v):
                a += .1 * (g - a)
                b += .001 * (g * g - b)
                p -= rate * (a / (1 - .9 ** step)) / (np.sqrt(b / (1 - .999 ** step)) + 1e-8)
    return mean, scale, net


def run(model, x, table):
    mean, scale, net = model
    o = np.tanh(np.tanh((x - mean) * scale @ net[0].T + net[1]) @ net[2].T + net[3])
    o[:, 0] = np.maximum(o[:, 0], 0)
    o[table[:, 0] < -60] = 0
    return o


def score(name, mouth, marks):
    """How well the lips match the marks: opening correlation, vowel recognition, mouth shut on M, P, B."""
    v = marks[np.clip(np.searchsorted(marks[:, 0], np.arange(len(mouth)) * 10 - 6, "right") - 1, 0, len(marks) - 1), 1]
    link = np.corrcoef(mouth[:, 0], [SHAPE[x][0] for x in v])[0, 1]
    long = np.nonzero(np.diff(marks[:, 0]) > 50)[0]
    at = {k: mouth[[min(int((marks[i, 0] + marks[i + 1, 0]) / 20 + .6), len(mouth) - 1) for i in long if marks[i, 1] == k]] for k in (A, O, U, I, MBP)}
    near = lambda m: min((A, O, U, I), key=lambda k: 2 * (m[0] - SHAPE[k][0]) ** 2 + .5 * (m[1] - SHAPE[k][1]) ** 2)
    a = np.mean([near(m) not in (I, U) for m in at[A]])
    i = np.mean([near(m) not in (A, O, U) for m in at[I]])
    shut = np.mean(at[MBP][:, 0] < .15)
    print(f"{name}: opening correlation {link:.2f}; A not I or U {a:.0%}; I not A, O, U {i:.0%}; shut on M, P, B {shut:.0%}; "
          f"width on I {at[I][:, 1].mean():.2f}, on O {at[O][:, 1].mean():.2f}, on U {at[U][:, 1].mean():.2f}")
    return link, a, shut


def fit(data, names, share=1.0):
    tone = np.mean([tone_of(data[k][0]) for k in names], 0)
    x, y, w = [], [], []
    for k in names:
        table, marks = data[k]
        n = int(len(table) * share) if k[0] == "Irina" else len(table)
        ok = np.nonzero(table[:n, 0] > -60)[0]
        want, weight = target(marks, len(table))
        x.append(features(table, tone)[ok]); y.append(want[ok]); w.append(weight[ok])
    return tone, train(np.vstack(x), np.vstack(y), np.vstack(w))


def main():
    with tempfile.TemporaryDirectory() as t:
        data = speech(t)
    if "--verify" in sys.argv:
        net = json.loads((APP / "src/voice.json").read_text("utf-8"))
        model = np.array(net["mean"]), np.array(net["scale"]), [np.array(net[k]) for k in ("w1", "b1", "w2", "b2")]
        gap = max(np.percentile(np.abs(run(model, features(d[0], np.array(net["tone"])), d[0]) - d[0][:, 17:19]), 99.9) for d in data.values())
        print(f"program and math differ by at most {gap:.4f}")
        assert gap < .01, "voice.rs disagrees with teach.py (or the program was not rebuilt)"
        return
    # test: Irina on new phrases, and Zira, whom the network never heard
    tone, model = fit(data, [k for k in VOICES if k[0] != "Zira"], .8)
    for k in (("Irina", 0), ("Zira", 0)):
        table, marks = data[k]
        cut = int(len(table) * .8) if k[0] == "Irina" else 0
        later = marks[marks[:, 0] >= cut * 10] - [cut * 10, 0]
        link, a, shut = score(("new phrases" if cut else "unseen voice") + f" ({k[0]})", run(model, features(table, tone), table)[cut:], later)
        assert link >= .6 and a >= .8 and shut >= .7, "lips do not match the sounds"
    tone, (mean, scale, net) = fit(data, VOICES)
    r = lambda a: np.round(np.asarray(a, float), 4).tolist()
    (APP / "src/voice.json").write_text(json.dumps(dict(tone=r(tone), mean=r(mean), scale=r(scale), **dict(zip(("w1", "b1", "w2", "b2"), map(r, net))))), "utf-8")
    print("wrote", APP / "src/voice.json")


if __name__ == "__main__":
    main()
