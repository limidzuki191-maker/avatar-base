//! Face on the assistant's request. face.exe (src/face_tool.rs) is a stdio MCP server; "face.exe joy" does the same in one command.
//! The feeling goes to the running avatar as a local datagram. Each of the two programs takes its own half from here.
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
const ABOUT: &str = "Changes the facial expression of the avatar on the user's screen. Call it at the start of every reply that carries a feeling, at the same time as you speak, and again when the feeling changes. Do not mention it out loud and do not wait for the result. joy: happiness, pride, warmth; care: sympathy, sadness, apology; wow: surprise; sly: smirk, joke, mischief, irony; doubt: doubt, distrust, disagreement; calm: neutral.";

pub fn serve() {
    if let Some(feeling) = std::env::args().nth(1) {
        let result = if FEELINGS.contains(&feeling.as_str()) { send(&feeling) } else { Err("unknown feeling: use joy, care, wow, sly, doubt or calm") };
        println!("{}", result.err().unwrap_or("shown on screen"));
        std::process::exit(result.is_err() as i32);
    }
    let mut out = std::io::stdout().lock();
    // bytes, not lines(): a non-UTF-8 line should yield a parse error, not stop the server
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

/// None: a notification, nothing to reply to.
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
        _ if params["name"] != "show_feeling" => ("no such tool", true),
        None => ("no such feeling", true),
        Some(f) => send(f).map_or_else(|why| (why, true), |_| ("shown on screen", false)),
    };
    json!({ "content": [{ "type": "text", "text": text }], "isError": bad })
}

/// Sends the feeling to the avatar and waits for its window to confirm: an "ok" without that means nothing.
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

/// Receiver inside the avatar. The sender gets a reply once the sign reaches the window.
pub struct Signs { socket: UdpSocket, from: Mutex<Option<SocketAddr>> }

pub fn listen(on: impl Fn(&str) + Send + 'static) -> Option<Arc<Signs>> {
    let signs = Arc::new(Signs { socket: UdpSocket::bind(("127.0.0.1", PORT)).ok()?, from: Mutex::new(None) });
    let mine = signs.clone();
    thread::spawn(move || {
        let mut block = [0u8; 16];
        loop {
            // Windows reports an oversized datagram as an error: keep listening, but don't spin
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
    /// The window got the sign and showed it (or is hidden and can't).
    pub fn answer(&self, hidden: bool) {
        let Some(from) = self.from.lock().unwrap().take() else { return };
        let word = if hidden { "hidden" } else { "shown" };
        let _ = self.socket.send_to(word.as_bytes(), from);
    }
}
