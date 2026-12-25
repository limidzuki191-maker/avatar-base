# Учит аватар понимать чувство по смыслу фразы. Основа: сеть rubert-tiny2-cedr-emotion-detection (models/rubert, 117 МБ, бесплатно),
# сверху маленькая надстройка на шесть чувств, выученная на teach_phrases.json так, как фразы слышит слушатель аватара, и на незаконченных фразах.
# teach_feel.py — обучить, записать vosk/feel.bin и ui/hint.js; teach_feel.py --verify — после сборки сверить программу с расчётом.
# Честная проверка на закрытых фразах: hear.py. Закрытые фразы для обучения не брать!
import json
import re
import subprocess
import sys
from pathlib import Path
import numpy as np

APP = Path(__file__).resolve().parent.parent
NET = APP / "models/rubert"
EXE = APP / "target/release/avatar.exe"
FEELS = ["спокойно", "радость", "сочувствие", "удивление", "насмешка", "сомнение"]
NAMES = ["calm", "joy", "care", "wow", "sly", "doubt"]
D, MAX = 312, 128
WORDS = .3                                                 # вес подсказки из списка слов ui/feel.js
f32 = np.float32


def low(text):
    return " ".join(re.findall(r"[а-яa-z]+", text.lower().replace("ё", "е")))


class Net:
    """rubert-tiny2 на numpy; то же самое считает src/feel.rs."""

    def __init__(self):
        raw = (NET / "model.safetensors").read_bytes()
        n = int.from_bytes(raw[:8], "little")
        self.w = {}
        for name, v in json.loads(raw[8:8 + n]).items():
            if name != "__metadata__" and v["dtype"] == "F32":
                a, b = v["data_offsets"]
                self.w[name.removeprefix("bert.")] = np.frombuffer(raw, f32, (b - a) // 4, 8 + n + a).reshape(v["shape"])
        words = self.w["embeddings.word_embeddings.weight"]
        self.size = (np.abs(words).max(1) / 127 + 1e-12).astype(f32)      # слова храним по байту на число
        self.bytes = np.round(words / self.size[:, None]).astype(np.int8)
        self.words = self.bytes * self.size[:, None]
        self.place = (self.w["embeddings.position_embeddings.weight"][:MAX] + self.w["embeddings.token_type_embeddings.weight"][0]).astype(f32)
        self.list = (NET / "vocab.txt").read_text("utf-8").rstrip("\n")
        self.vocab = {w: i for i, w in enumerate(self.list.split("\n"))}
        assert len(self.vocab) == len(words)

    def pieces(self, text):
        out = []
        for word in low(text).split():
            at, got = 0, []
            while at < len(word):
                end = next((e for e in range(len(word), at, -1) if ("##" if at else "") + word[at:e] in self.vocab), None)
                if end is None:
                    got = ["[UNK]"]
                    break
                got.append(("##" if at else "") + word[at:end])
                at = end
            out += got
        return [self.vocab[p] for p in (["[CLS]"] + out)[:MAX - 1] + ["[SEP]"]]

    def lin(self, x, name):
        return x @ self.w[name + ".weight"].T + self.w[name + ".bias"]

    def norm(self, x, name):
        return (x - x.mean(-1, keepdims=True)) / np.sqrt(x.var(-1, keepdims=True) + f32(1e-12)) * self.w[name + ".weight"] + self.w[name + ".bias"]

    def prints(self, texts):
        """Отпечаток фразы: первый знак и среднее по словам после каждого из трёх слоёв."""
        order, out = sorted(range(len(texts)), key=lambda i: len(texts[i])), np.zeros((len(texts), 6 * D), f32)
        for s in range(0, len(order), 64):
            ids = [self.pieces(texts[i]) for i in order[s:s + 64]]
            n = max(map(len, ids))
            x, on = np.array([i + [0] * (n - len(i)) for i in ids]), np.array([[1] * len(i) + [0] * (n - len(i)) for i in ids], f32)
            h, got = self.norm(self.words[x] + self.place[:n], "embeddings.LayerNorm"), []
            for layer in range(3):
                k = f"encoder.layer.{layer}."
                q, key, v = (self.lin(h, k + "attention.self." + p).reshape(len(ids), n, 12, 26).transpose(0, 2, 1, 3) for p in ("query", "key", "value"))
                a = q @ key.transpose(0, 1, 3, 2) * f32(26 ** -.5) + (1 - on[:, None, None]) * f32(-1e9)
                a = np.exp(a - a.max(-1, keepdims=True))
                mixed = (a / a.sum(-1, keepdims=True) @ v).transpose(0, 2, 1, 3).reshape(len(ids), n, D)
                h = self.norm(h + self.lin(mixed, k + "attention.output.dense"), k + "attention.output.LayerNorm")
                h = self.norm(h + self.lin(gelu(self.lin(h, k + "intermediate.dense")), k + "output.dense"), k + "output.LayerNorm")
                got += [h[:, 0], (h * on[..., None]).sum(1) / on.sum(1, keepdims=True)]
            out[order[s:s + 64]] = np.hstack(got)
        return out


def gelu(x):
    t = 1 / (1 + .3275911 * .70710678 * abs(x))
    y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - .284496736) * t + .254829592) * t * np.exp(-x * x / 2)
    return x * .5 * (1 + np.sign(x) * y)


def cues(texts):
    """Что находит в тексте список слов ui/feel.js: чувство с силой 1 или 0,5; ничего — «спокойно»."""
    js = """import { feeling } from %s; let s = ''; for await (const c of process.stdin) s += c;
    console.log(JSON.stringify(JSON.parse(s).map((t) => feeling(t)?.slice(0, 2) ?? ['calm', 1])));""" % json.dumps((APP / "ui/feel.js").as_uri())
    got = subprocess.run(["node", "--input-type=module", "-e", js], input=json.dumps(texts), capture_output=True, text=True, encoding="utf-8", check=True).stdout
    out = np.zeros((len(texts), 6), f32)
    for row, (name, force) in zip(out, json.loads(got)):
        row[NAMES.index(name)] = force * WORDS
    return out


def examples():
    """(набор, целая ли фраза, текст, цель, вес). heard: [доля сказанного, что расслышано]; на половине фразы чувство ещё неясно."""
    for r in json.loads((APP / "tools/teach_phrases.json").read_text("utf-8")):
        for share, text in [[1, r["text"]]] + r["heard"]:
            sure = 1 if share == 1 else .8 if share >= .7 else .5
            y = np.eye(6, dtype=f32)[FEELS.index(r["feel"])] * sure
            y[0] += 1 - sure
            if low(text):
                yield r["set"], share == 1, low(text), y, 1 if share == 1 else .45


def fit(x, y, weight, l2=3e-4, steps=240):
    x = np.c_[x, np.ones(len(x), f32)]
    b, m, v, weight = np.zeros((x.shape[1], 6), f32), 0, 0, (weight / weight.sum())[:, None].astype(f32)
    for s in range(1, steps + 1):
        g = x.T @ ((softmax(x @ b) - y) * weight) + l2 * np.r_[b[:-1], np.zeros((1, 6), f32)]
        m, v = .9 * m + .1 * g, .999 * v + .001 * g * g
        b -= .04 * (m / (1 - .9 ** s)) / (np.sqrt(v / (1 - .999 ** s)) + 1e-8)
    return b


def softmax(z):
    p = np.exp(z - z.max(1, keepdims=True))
    return p / p.sum(1, keepdims=True)


def main():
    net = Net()
    if "--verify" in sys.argv:
        raw = (APP / "vosk/feel.bin").read_bytes()
        tail = np.frombuffer(raw, f32, 12 * D + 36 * D + 6, len(raw) - 4 * (48 * D + 6))
        mean, scale, w, b = tail[:6 * D], tail[6 * D:12 * D], tail[12 * D:-6].reshape(6, 6 * D), tail[-6:]
        texts = [low(r["text"]) for r in json.loads((APP / "tools/teach_phrases.json").read_text("utf-8"))[::9]]
        got = subprocess.run([EXE, "--feel"], input="\n".join(texts).encode("utf-8"), capture_output=True, check=True, cwd=APP / "vosk").stdout.decode().splitlines()
        gap = np.abs(np.array([line.split() for line in got], float) - ((net.prints(texts) - mean) * scale @ w.T + b)).max()
        print(f"фраз {len(texts)}, программа и расчёт расходятся не больше чем на {gap:.4f}")
        assert gap < .02, "feel.rs считает не так, как teach_feel.py (или программу не пересобрали)"
        return
    group, whole, texts, y, weight = map(list, zip(*examples()))
    group, whole, y, weight = np.array(group), np.array(whole), np.array(y), np.array(weight, f32)
    x, hint = net.prints(texts), cues(texts)
    mean, scale = x.mean(0), 1 / (x.std(0) + 1e-3) / np.sqrt(6 * D).astype(f32)
    x = np.c_[(x - mean) * scale, hint].astype(f32)
    for g in ("a", "b", "c"):                              # каждый набор писал другой автор: учим без него и проверяем на нём
        test = (group == g) & whole
        ok = softmax(np.c_[x[test], np.ones(test.sum())] @ fit(x[group != g], y[group != g], weight[group != g])).argmax(1) == y[test].argmax(1)
        print(f"чужой набор {g}: верно {ok.mean():.0%} из {test.sum()}")
    b = fit(x, y, weight)
    head = [mean, scale, b[:6 * D].T, b[-1]]
    w = lambda name: [net.w[name + ".weight"], net.w[name + ".bias"]]
    parts = [net.size, None, net.place, *w("embeddings.LayerNorm")]
    for layer in range(3):
        k = f"encoder.layer.{layer}."
        for name in ("attention.self.query", "attention.self.key", "attention.self.value", "attention.output.dense", "attention.output.LayerNorm", "intermediate.dense", "output.dense", "output.LayerNorm"):
            parts += w(k + name)
    words = net.list.encode("utf-8")
    blob = len(words).to_bytes(4, "little") + words + b"".join(net.bytes.tobytes() if p is None else np.asarray(p, "<f4").tobytes() for p in parts + head)
    (APP / "vosk/feel.bin").write_bytes(blob)
    table = ", ".join(f"{n}: [{', '.join(f'{v:.3f}' for v in b[6 * D + i] * WORDS)}]" for i, n in enumerate(NAMES))
    (APP / "ui/hint.js").write_text("// Пишет tools/teach_feel.py: сколько слово из списка добавляет к оценкам сети.\nexport const HINT = { " + table + " };\n", "utf-8", newline="\n")
    print(f"записано: vosk/feel.bin {len(blob) / 1e6:.0f} МБ и ui/hint.js; примеров {len(texts)}")


if __name__ == "__main__":
    main()
