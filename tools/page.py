"""Выполняет скрипт в невидимом Chrome или Edge рядом с файлами ui/ и собирает то, что он прислал через send(имя, данные)."""
import json
import os
import subprocess
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
PLACES = [os.path.join(os.environ.get(v, ""), p) for p in ("Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe")
          for v in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
PAGE = """<!doctype html><meta charset="utf-8"><script type="module">
const send = async (name, body) => {
  for (let i = 0; ; i++) try { return await fetch('/send?' + name, { method: 'POST', body }); } catch (e) {
    if (i > 5) throw e;                                    // сервер бывает занят: повторяем
    await new Promise((ready) => setTimeout(ready, 50));
  }
};
try { const data = await (await fetch('/data')).json(); %s
  await send('done', ''); } catch (e) { await send('done', String(e.stack || e)); }
</script>"""


def run(script, data=None, seconds=60):
    """script — тело модуля JavaScript: data уже прочитаны, доступны await, import('/rig.js') и send. Возвращает {имя: байты}."""
    browser = os.environ.get("CHROME") or next((p for p in PLACES if os.path.isfile(p)), None)
    if not browser:
        raise SystemExit("Не найден Chrome или Edge. Укажите путь к нему в переменной CHROME.")
    pages = {"/": ("text/html; charset=utf-8", PAGE % script), "/data": ("application/json", json.dumps(data))}
    got, done = {}, threading.Event()

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(APP / "ui"))

        def do_GET(self):
            if self.path not in pages:
                return super().do_GET()
            kind, body = pages[self.path][0], pages[self.path][1].encode()
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            name = self.path.partition("?")[2]
            got[name] = self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(204)
            self.end_headers()
            if name == "done":
                done.set()

        def log_message(self, *args):
            pass

    web = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        job = subprocess.Popen([browser, "--headless=new", f"--user-data-dir={folder}/profile", "--no-first-run", "--disable-extensions",
                                f"http://127.0.0.1:{web.server_port}/"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            if not done.wait(seconds):
                raise SystemExit("Браузер не ответил вовремя.")
        finally:
            job.terminate()
            job.wait(10)
            web.shutdown()
    error = got.pop("done").decode()
    if error:
        raise SystemExit("Ошибка на странице: " + error)
    return got
