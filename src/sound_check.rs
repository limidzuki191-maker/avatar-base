//! Listening test: sound-check [--pid N] [--seconds N]. Analyze a recording: sound-check --raw file (16 kHz, 16-bit, mono).
//! sound-check --pcm: pipes call audio straight to another program, nothing hits the disk.

mod sound;
mod voice;

use std::{io::Write, sync::mpsc, time::{Duration, Instant}};

use windows::Win32::System::SystemInformation::GetLocalTime;

fn db(samples: &[f32]) -> f64 {
    let square = samples.iter().map(|&s| (s as f64).powi(2)).sum::<f64>() / samples.len().max(1) as f64;
    (10.0 * square.log10()).max(-120.0)
}

enum Message { Samples(Vec<f32>), Call(bool) }

/// For tools/teach.py: level, 16 bands and mouth shape for every 10 ms.
fn raw(path: &str) {
    let bytes = std::fs::read(path).expect("cannot open the recording");
    let samples: Vec<f32> = bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
    let mut voice = voice::Voice::new();
    let mut out = String::new();
    for chunk in samples.chunks_exact(160) {
        let m = voice.push(chunk);
        let (level, bands) = voice.bands();
        out += &format!("{level:.3}");
        for b in bands { out += &format!(" {b:.3}"); }
        out += &format!(" {:.4} {:.4} {:.4}\n", m.open, m.wide, m.loud);
    }
    print!("{out}");
}

fn pcm() {
    let (tx, rx) = mpsc::channel();
    sound::listen(None, move |event| if let sound::Event::Samples(s) = event {
        let _ = tx.send(s.iter().flat_map(|v| ((v * 32767.0) as i16).to_le_bytes()).collect::<Vec<u8>>());
    });
    let mut out = std::io::stdout().lock();
    for chunk in rx {
        if out.write_all(&chunk).is_err() { return; }
    }
}

fn main() {
    let all: Vec<String> = std::env::args().skip(1).collect();
    if all == ["--pcm"] { return pcm(); }
    if let [key, path] = &all[..] {
        if key == "--raw" { return raw(path); }
    }
    let (mut pid, mut seconds) = (None, 60u64);
    let mut args = std::env::args().skip(1);
    while let Some(key) = args.next() {
        let value = args.next().and_then(|v| v.parse::<u64>().ok());
        match (key.as_str(), value) {
            ("--pid", Some(v)) => pid = Some(v as u32),
            ("--seconds", Some(v)) => seconds = v,
            _ => {
                eprintln!("Options: --pid N, --seconds N");
                std::process::exit(2);
            }
        }
    }

    let (tx, rx) = mpsc::channel();
    sound::listen(pid, move |event| {
        let _ = tx.send(match event {
            sound::Event::Samples(s) => Message::Samples(s.to_vec()),
            sound::Event::Call(on) => Message::Call(on),
        });
    });

    let start = Instant::now();
    let end = start + Duration::from_secs(seconds);
    let mut call = false;
    println!("headphones wireless: {}", sound::wireless());
    let mics = sound::Mics::find();
    let (mut loud, mut chunks, mut max, mut in_call) = (0u32, 0u32, -120.0f64, 0.0);
    let mut window = Vec::new();
    let mut printed = start;
    while printed < end {
        let next = (printed + Duration::from_millis(200)).min(end);
        while let Ok(message) = rx.recv_timeout(next.saturating_duration_since(Instant::now())) {
            match message {
                Message::Samples(s) => {
                    let level = db(&s);
                    chunks += 1;
                    loud += u32::from(level > -50.0);
                    max = max.max(level);
                    window.extend(s);
                }
                Message::Call(on) => call = on,
            }
            if Instant::now() >= next { break; }
        }
        if call { in_call += (next - printed).as_secs_f64(); }
        printed = next;
        let level = db(&window);
        window.clear();
        let t = unsafe { GetLocalTime() };
        println!(
            "{:02}:{:02}:{:02}.{} call={} mic {:.3} {:7.1} dB {}",
            t.wHour, t.wMinute, t.wSecond, t.wMilliseconds / 100,
            u8::from(call), mics.level(), level,
            "#".repeat(((level + 90.0) / 3.0).max(0.0) as usize)
        );
    }
    println!(
        "Total: sound above -50 dB {:.1} s, peak {max:.1} dB, call {in_call:.1} s, chunks {chunks}",
        loud as f64 / 100.0
    );
}
