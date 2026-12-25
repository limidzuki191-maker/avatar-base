//! The assistant's words. A second process, "avatar.exe --words", takes audio and returns the heard text (Vosk library, offline).
//! A separate process so Windows reclaims all model memory after a call and a recognizer crash can't take down the avatar.
//! The feeling net (feel.rs) scores each phrase right away. Neither audio nor text is written to disk.

use std::{
    ffi::{c_char, c_int, c_void, CStr},
    io::{BufRead, BufReader, Read, Write},
    mem::transmute,
    os::windows::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
    sync::mpsc::{sync_channel, SyncSender},
    thread,
};

use serde_json::{json, Value};
use windows::{
    core::{s, HSTRING},
    Win32::System::{
        LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH},
        Threading::BELOW_NORMAL_PRIORITY_CLASS,
    },
};

const BLOCK: usize = 3200; // 100 ms: 16 kHz, 16-bit, mono
const PAUSE: u64 = 1_200; // ms of silence after which a new thought starts and the net drops earlier words
const FRESH: u64 = 30_000; // ms: the library hoards phrase hypotheses, 150 MB per 10 min of speech; restart between phrases

/// Starts the listener; on gets the phrase text as it is spoken, net scores (z), phrase end (end), and empty text between phrases.
/// The listener exits on its own when the sender closes or the avatar is gone.
pub fn start(on: impl Fn(Value) + Send + 'static) -> Option<SyncSender<Vec<u8>>> {
    let mut child = Command::new(std::env::current_exe().ok()?)
        .arg("--words")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .creation_flags(BELOW_NORMAL_PRIORITY_CLASS.0)
        .spawn()
        .ok()?;
    let (mut input, output) = (child.stdin.take()?, child.stdout.take()?);
    let (to, from) = sync_channel::<Vec<u8>>(3000); // 30 s of 10 ms chunks: covers model loading, beyond that extra is dropped
    thread::spawn(move || for chunk in from {
        if input.write_all(&chunk).is_err() { break; }
    });
    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let [_, text, end, marks] = line.split('\t').collect::<Vec<_>>()[..] {
                let z: Vec<f32> = marks.split(' ').filter_map(|m| m.parse().ok()).collect();
                on(json!({ "said": text, "end": end == "1", "z": z }));
            }
        }
        let _ = child.wait();
    });
    Some(to)
}

/// The listener itself: audio in; on every change, tab-separated "millisecond, text, sentence end 0 or 1, six scores" out.
/// The text accumulates: back-to-back sentences are joined, or the net would judge the second without the first.
pub fn serve() -> Option<()> {
    let dir = std::env::current_exe().ok()?.parent()?.join("vosk");
    std::env::set_current_dir(&dir).ok()?; // the library chokes on non-ASCII paths, so open the model as "model"
    unsafe {
        let lib = LoadLibraryExW(&HSTRING::from(dir.join("libvosk.dll").as_path()), None, LOAD_WITH_ALTERED_SEARCH_PATH).ok()?;
        // otherwise eight threads grab an extra gigabyte up front while loading the model
        if let Some(threads) = GetProcAddress(lib, s!("_ZN5kaldi13g_num_threadsE")) { *(threads as *mut c_int) = 1; }
        let quiet: extern "C" fn(c_int) = transmute(GetProcAddress(lib, s!("vosk_set_log_level"))?);
        let load: extern "C" fn(*const c_char) -> *mut c_void = transmute(GetProcAddress(lib, s!("vosk_model_new"))?);
        let new: extern "C" fn(*mut c_void, f32) -> *mut c_void = transmute(GetProcAddress(lib, s!("vosk_recognizer_new"))?);
        let free: extern "C" fn(*mut c_void) = transmute(GetProcAddress(lib, s!("vosk_recognizer_free"))?);
        let push: extern "C" fn(*mut c_void, *const u8, c_int) -> c_int = transmute(GetProcAddress(lib, s!("vosk_recognizer_accept_waveform"))?);
        let whole: extern "C" fn(*mut c_void) -> *const c_char = transmute(GetProcAddress(lib, s!("vosk_recognizer_result"))?);
        let part: extern "C" fn(*mut c_void) -> *const c_char = transmute(GetProcAddress(lib, s!("vosk_recognizer_partial_result"))?);

        quiet(-1);
        let feel = crate::feel::Feel::load(Path::new("feel.bin")); // no file: the feeling is found from the word list
        let model = load(c"model".as_ptr());
        if model.is_null() { return None; }
        let mut ear = new(model, 16000.0);
        let (mut input, mut out) = (std::io::stdin().lock(), std::io::stdout().lock());
        let (mut block, mut ms, mut born, mut last) = ([0u8; BLOCK], 0, 0, String::new());
        let (mut told, mut ended): (Vec<String>, u64) = (Vec::new(), 0); // finished sentences of this thought
        while !ear.is_null() && input.read_exact(&mut block).is_ok() {
            ms += 100;
            let done = push(ear, block.as_ptr(), BLOCK as c_int) == 1;
            let answer: Value = serde_json::from_slice(CStr::from_ptr(if done { whole(ear) } else { part(ear) }).to_bytes()).ok()?;
            let text = answer[if done { "text" } else { "partial" }].as_str().unwrap_or_default();
            if text != last || done && !text.is_empty() {
                if last.is_empty() && ms - ended > PAUSE { told.clear(); }
                let whole = if text.is_empty() { String::new() } else { told.iter().map(String::as_str).chain([text]).collect::<Vec<_>>().join(" ") };
                let marks = feel.as_ref().filter(|_| !text.is_empty()).map(|f| f.think(&whole).map(|z| format!("{z:.3}")).join(" ")).unwrap_or_default();
                writeln!(out, "{ms}\t{whole}\t{}\t{marks}", done as u8).and_then(|_| out.flush()).ok()?;
                if done && !text.is_empty() {
                    told.push(text.to_owned());
                    while told.iter().map(|t| t.split(' ').count()).sum::<usize>() > 30 { told.remove(0); }
                    ended = ms;
                }
                last = text.to_owned();
            }
            if done && ms - born >= FRESH {
                free(ear);
                ear = new(model, 16000.0);
                born = ms;
            }
        }
    }
    Some(())
}
