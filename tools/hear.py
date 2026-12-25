# Проверка чувства по словам от начала до конца: голос Windows читает phrases.json в файлы (вслух ничего не звучит),
# слушатель «avatar.exe --words» распознаёт и оценивает фразу сетью, ui/feel.js решает. Запуск: hear.py [закрытые | открытые | черновые]
# В phrases.json: набор, вид, чувство, текст. По «закрытым» фразам правила не настраивали: это честная оценка. Не подгонять под них!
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

EXE = teach.APP / "target/release/avatar.exe"                 # рядом нужна папка vosk или ссылка на неё
NAMES = dict(радость="joy", сочувствие="care", удивление="wow", насмешка="sly", сомнение="doubt", спокойно="calm")
FEEL = """import { MOODS, Talk } from %s; let s = ''; for await (const c of process.stdin) s += c;
console.log(JSON.stringify(JSON.parse(s).map((all) => { const talk = new Talk(Math.random); for (const [t, z, end] of all) talk.hear(t, z, end); return -talk.at.mood >= MOODS[talk.mood].hold * talk.force ? 'calm' : talk.mood; })));"""


def hear(folder, numbers):
    """Одна длинная запись из фраз с тремя секундами тишины; по времени строк видно, какая фраза звучала."""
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
        with ThreadPoolExecutor(3) as pool:                # три слушателя: каждому около 200 МБ памяти
            for part in pool.map(lambda k: hear(t, list(range(k, len(rows), 3))), range(3)):
                heard.update(part)
    script = FEEL % json.dumps((teach.APP / "ui/talk.js").as_uri())
    got = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps([heard[i] for i in range(len(rows))]), capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    count = {}
    for (kind, how, feel, _), g in zip(rows, got):
        want = NAMES[feel]
        c = count.setdefault((kind, how), Counter())
        c["всего"] += 1
        c["верно" if g == want else "остался спокойным" if g == "calm" else "другое чувство"] += 1
        c["улыбка на грустном"] += want == "care" and g in ("joy", "sly")
    for (kind, how), c in count.items():
        print(f"{kind}, {how}: верно {c['верно']} из {c['всего']} ({c['верно'] / c['всего']:.0%}), остался спокойным {c['остался спокойным']}, "
              f"другое чувство {c['другое чувство']}, улыбка на грустном {c['улыбка на грустном']}")
    # одна улыбка на грустном известна и описана в docs/feelings.md; больше — значит стало хуже
    assert sum(c["улыбка на грустном"] for c in count.values()) <= 1, "улыбается, когда помощник говорит о грустном"
    assert sum(c["верно"] for c in count.values()) > .65 * len(rows), "чувства угадываются хуже прежнего"


if __name__ == "__main__":
    main()
