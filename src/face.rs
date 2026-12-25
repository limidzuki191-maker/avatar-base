//! Лицо по просьбе помощника. Программа face.exe (src/face_tool.rs) — MCP-сервер по stdio, а «face.exe joy» — то же одной командой.
//! Чувство уходит запущенному аватару датаграммой на этом же компьютере. Каждая из двух программ берёт отсюда свою половину.
#![allow(dead_code)]

use std::{
    io::{BufRead, Write},
    net::{SocketAddr, UdpSocket},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

use serde_json::{json, Value};

pub const PORT: u16 = 47611;
const FEELINGS: [&str; 6] = ["joy", "care", "wow", "sly", "doubt", "calm"];
const ABOUT: &str = "Меняет выражение лица аватара на экране пользователя. Вызывай в начале каждой реплики, в которой есть чувство, одновременно с речью, и ещё раз, когда чувство меняется. Вслух об этом не говори и ответа не жди. joy — радость, гордость, тепло; care — сочувствие, грусть, извинение; wow — удивление; sly — усмешка, шутка, хитрость, ирония; doubt — сомнение, недоверие, несогласие; calm — спокойно.";

pub fn serve() {
    if let Some(feeling) = std::env::args().nth(1) {
        let result = if FEELINGS.contains(&feeling.as_str()) { send(&feeling) } else { Err("unknown feeling: use joy, care, wow, sly, doubt or calm") };
        println!("{}", result.err().unwrap_or("shown on screen"));
        std::process::exit(result.is_err() as i32);
    }
    let mut out = std::io::stdout().lock();
    // байтами, а не lines(): строка не в UTF-8 должна дать ошибку разбора, а не остановить сервер
    for line in std::io::stdin().lock().split(b'\n').map_while(Result::ok) {
        let reply = match serde_json::from_slice::<Value>(&line) {
            Ok(ask) => answer(&ask),
            Err(_) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } })),
        };
        if let Some(reply) = reply {
            if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() { break; }
        }
    }
}

/// None — отвечать не на что: уведомление.
fn answer(ask: &Value) -> Option<Value> {
    let id = ask.get("id")?;
    let method = ask["method"].as_str().unwrap_or_default();
    if method.starts_with("notifications/") { return None; }
    let result = match method {
        "initialize" => json!({
            "protocolVersion": ask["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "avatar-face", "version": env!("CARGO_PKG_VERSION") },
        }),
        "ping" => json!({}),
        "tools/list" => json!({ "tools": [{
            "name": "show_feeling",
            "description": ABOUT,
            "inputSchema": {
                "type": "object",
                "properties": { "feeling": { "type": "string", "enum": FEELINGS } },
                "required": ["feeling"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false },
        }] }),
        "tools/call" => call(&ask["params"]),
        _ => return Some(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Method not found" } })),
    };
    Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

fn call(params: &Value) -> Value {
    let feeling = params["arguments"]["feeling"].as_str().filter(|f| FEELINGS.contains(f));
    let (text, bad) = match feeling {
        _ if params["name"] != "show_feeling" => ("нет такого действия", true),
        None => ("нет такого чувства", true),
        Some(f) => send(f).map_or_else(|why| (why, true), |_| ("shown on screen", false)),
    };
    json!({ "content": [{ "type": "text", "text": text }], "isError": bad })
}

/// Отправляет чувство аватару и ждёт подтверждения от его окна: «ok» без него ничего не значит.
fn send(feeling: &str) -> Result<(), &'static str> {
    let mut block = [0u8; 16];
    let answer = UdpSocket::bind(("127.0.0.1", 0)).and_then(|socket| {
        socket.set_read_timeout(Some(Duration::from_millis(700)))?;
        socket.send_to(feeling.as_bytes(), ("127.0.0.1", PORT))?;
        socket.recv(&mut block)
    });
    match answer {
        Ok(n) if &block[..n] == b"shown" => Ok(()),
        Ok(_) => Err("not shown: the avatar is hidden"),
        Err(_) => Err("not shown: no answer, the avatar is not running or cannot be reached from here"),
    }
}

/// Приёмник в самом аватаре. Ответ уходит отправителю, когда знак дошёл до окна.
pub struct Signs { socket: UdpSocket, from: Mutex<Option<SocketAddr>> }

pub fn listen(on: impl Fn(&str) + Send + 'static) -> Option<Arc<Signs>> {
    let signs = Arc::new(Signs { socket: UdpSocket::bind(("127.0.0.1", PORT)).ok()?, from: Mutex::new(None) });
    let mine = signs.clone();
    thread::spawn(move || {
        let mut block = [0u8; 16];
        loop {
            // слишком длинная датаграмма в Windows приходит ошибкой: слушаем дальше, но не крутимся вхолостую
            let Ok((n, from)) = mine.socket.recv_from(&mut block) else { thread::sleep(Duration::from_millis(100)); continue };
            if let Some(name) = FEELINGS.iter().find(|f| f.as_bytes() == &block[..n]) {
                *mine.from.lock().unwrap() = Some(from);
                on(name);
            }
        }
    });
    Some(signs)
}

impl Signs {
    /// Окно получило знак и показало его (или скрыто и показать не может).
    pub fn answer(&self, hidden: bool) {
        let Some(from) = self.from.lock().unwrap().take() else { return };
        let word = if hidden { "hidden" } else { "shown" };
        let _ = self.socket.send_to(word.as_bytes(), from);
    }
}
