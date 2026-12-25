# End-to-end test of feelings from words: a Windows voice reads phrases.json into files (nothing plays aloud),
# the "avatar.exe --words" listener recognizes and scores each phrase, ui/feel.js decides. Usage: hear.py [closed | open | draft]
# phrases.json rows: set, kind, feeling, text. No rule was tuned on the closed phrases, so they give an honest score. Don't fit to them!
import json
import subprocess
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import teach

EXE = teach.APP / "target/release/avatar.exe"                 # needs the vosk folder, or a link to it, next to it
FEEL = """import { MOODS, Talk } from %s; let s = ''; for await (const c of process.stdin) s += c;
console.log(JSON.stringify(JSON.parse(s).map((all) => { const talk = new Talk(Math.random); for (const [t, z, end] of all) talk.hear(t, z, end); return -talk.at.mood >= MOODS[talk.mood].hold * talk.force ? 'calm' : talk.mood; })));"""


def hear(folder, numbers):
    """One long recording of phrases with three seconds of silence between; line timestamps show which phrase was playing."""
    audio, ends = b"", []
    for i in numbers:
        audio += (folder / f"{i}.raw").read_bytes() + bytes(96000)
        ends.append(len(audio) / 32)
    out = subprocess.run([EXE, "--words"], input=audio, capture_output=True, check=True).stdout.decode("utf-8")
    texts, k = {i: [] for i in numbers}, 0
    for line in out.splitlines():
        ms, text, end, marks = line.split("\t")
        while int(ms) > ends[k]:
            k += 1
        texts[numbers[k]].append([text, [float(m) for m in marks.split()], end == "1"])
    return texts


def main():
    rows = [r for r in json.loads((teach.APP / "tools/phrases.json").read_text("utf-8")) if r[0] in sys.argv[1:] or len(sys.argv) < 2]
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        for i, row in enumerate(rows):
            (t / f"{i}.t").write_text(row[3], "utf-8")
        calls = [f"[Make]::Run('Microsoft Irina Desktop', [IO.File]::ReadAllText('{t / f'{i}.t'}'), 0, '{t / str(i)}')" for i in range(len(rows))]
        (t / "speak.ps1").write_text(teach.SPEAK + "\n".join(calls), "utf-8-sig")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(t / "speak.ps1")], check=True)
        heard = {}
        with ThreadPoolExecutor(3) as pool:                # three listeners, about 200 MB of memory each
            for part in pool.map(lambda k: hear(t, list(range(k, len(rows), 3))), range(3)):
                heard.update(part)
    script = FEEL % json.dumps((teach.APP / "ui/talk.js").as_uri())
    got = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps([heard[i] for i in range(len(rows))]), capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    count = {}
    for (kind, how, feel, _), g in zip(rows, got):
        c = count.setdefault((kind, how), Counter())
        c["total"] += 1
        c["correct" if g == feel else "stayed calm" if g == "calm" else "other feeling"] += 1
        c["smiled at a sad phrase"] += feel == "care" and g in ("joy", "sly")
    for (kind, how), c in count.items():
        print(f"{kind}, {how}: correct {c['correct']} of {c['total']} ({c['correct'] / c['total']:.0%}), stayed calm {c['stayed calm']}, "
              f"other feeling {c['other feeling']}, smiled at a sad phrase {c['smiled at a sad phrase']}")
    # one smile at a sad phrase is known and described in docs/feelings.md; more means things got worse
    assert sum(c["smiled at a sad phrase"] for c in count.values()) <= 1, "smiles while the assistant talks about something sad"
    assert sum(c["correct"] for c in count.values()) > .65 * len(rows), "feelings are guessed worse than before"


if __name__ == "__main__":
    main()
