//! Mouth shape from voice audio. A small net trained on Windows voices with phoneme labels: tools/teach.py → voice.json.

use std::f32::consts::PI;

use serde::Deserialize;

const N: usize = 512; // 32 ms window at 16 kHz
const BANDS: usize = 16;
const CENTERS: [f32; BANDS] = [
    200., 350., 500., 650., 800., 1000., 1250., 1550., 1900., 2300., 2750., 3250., 3900., 4700., 5600., 6800.,
];
const SILENCE: f32 = -60.0;

/// open 0…1 mouth opening, wide −1 rounded (oh, oo) … 1 spread (ee, eh), loud 0…1 volume for this voice.
#[derive(Clone, Copy, Default)]
pub struct Mouth { pub open: f32, pub wide: f32, pub loud: f32 }

#[derive(Deserialize)]
struct Net {
    tone: [f32; BANDS],
    mean: Vec<f32>,
    scale: Vec<f32>,
    w1: Vec<Vec<f32>>,
    b1: Vec<f32>,
    w2: Vec<Vec<f32>>,
    b2: Vec<f32>,
}

pub struct Voice {
    net: Net,
    ring: [f32; N],
    peak: f32,            // loudest recent speech, dB
    tone: [f32; BANDS],   // this voice's average timbre: subtract it and a new voice resembles the training ones
    heard: f32,
    past: [[f32; BANDS + 1]; 3],
}

impl Voice {
    pub fn new() -> Self {
        let net: Net = serde_json::from_str(include_str!("voice.json")).expect("voice.json");
        Self { tone: net.tone, net, ring: [0.0; N], peak: -20.0, heard: 0.0, past: [Self::silent(); 3] }
    }

    fn silent() -> [f32; BANDS + 1] {
        let mut x = [0.0; BANDS + 1];
        x[BANDS] = -4.5;
        x
    }

    /// Level and frequency bands of the latest window, dB.
    pub fn bands(&self) -> (f32, [f32; BANDS]) {
        let level = db(self.ring.iter().map(|x| x * x).sum::<f32>() / N as f32);
        let mut out = [0.0; BANDS];
        if level < SILENCE { return (level, out); }
        let mut re: [f32; N] = std::array::from_fn(|i| self.ring[i] * (0.5 - 0.5 * (2.0 * PI * i as f32 / N as f32).cos()));
        let mut im = [0.0; N];
        fft(&mut re, &mut im);
        for (b, out) in out.iter_mut().enumerate() {
            let c = CENTERS[b];
            // at least 200 Hz wide, or a voice harmonic drifts in and out of the band
            let lo = 200f32.max(if b > 0 { c - CENTERS[b - 1] } else { 0.0 });
            let hi = 200f32.max(if b + 1 < BANDS { CENTERS[b + 1] - c } else { 0.0 });
            let mut sum = 0.0;
            for k in 1..N / 2 {
                let d = k as f32 * 16_000.0 / N as f32 - c;
                let w = 1.0 - if d < 0.0 { -d / lo } else { d / hi };
                if w > 0.0 { sum += w * (re[k] * re[k] + im[k] * im[k]); }
            }
            *out = db(sum / N as f32);
        }
        (level, out)
    }

    /// The next 10 ms of audio (160 samples, 16 kHz).
    pub fn push(&mut self, chunk: &[f32]) -> Mouth {
        self.ring.copy_within(chunk.len().., 0);
        self.ring[N - chunk.len()..].copy_from_slice(chunk);
        let (level, bands) = self.bands();
        let mut now = Self::silent();
        if level >= SILENCE {
            self.peak = if level > self.peak { self.peak + (level - self.peak) * 0.2 } else { (self.peak - 0.01).max(-45.0) };
            let average = bands.iter().sum::<f32>() / BANDS as f32;
            let shape = bands.map(|b| b - average);
            if level > self.peak - 25.0 {
                self.heard += 1.0;
                for (t, s) in self.tone.iter_mut().zip(shape) { *t += (s - *t) / (self.heard + 60.0).min(1000.0); }
            }
            for i in 0..BANDS { now[i] = (shape[i] - self.tone[i]) / 10.0; }
            now[BANDS] = ((level - self.peak) / 10.0).max(-4.5);
        }
        let before = self.past[0];
        self.past.rotate_left(1);
        self.past[2] = now;
        if level < SILENCE { return Mouth::default(); }

        let x: Vec<f32> = (0..2 * (BANDS + 1))
            .map(|i| if i <= BANDS { now[i] } else { now[i - BANDS - 1] - before[i - BANDS - 1] })
            .zip(self.net.mean.iter().zip(&self.net.scale))
            .map(|(v, (m, s))| (v - m) * s)
            .collect();
        let layer = |w: &[Vec<f32>], b: &[f32], x: &[f32]| -> Vec<f32> {
            w.iter().zip(b).map(|(row, b)| (row.iter().zip(x).map(|(w, x)| w * x).sum::<f32>() + b).tanh()).collect()
        };
        let hidden = layer(&self.net.w1, &self.net.b1, &x);
        let out = layer(&self.net.w2, &self.net.b2, &hidden);
        Mouth { open: out[0].max(0.0), wide: out[1], loud: (1.0 + (level - self.peak) / 18.0).clamp(0.0, 1.0) }
    }
}

fn db(power: f32) -> f32 { 10.0 * (power + 1e-12).log10() }

fn fft(re: &mut [f32; N], im: &mut [f32; N]) {
    for i in 0..N {
        let j = i.reverse_bits() >> (usize::BITS - N.trailing_zeros());
        if i < j { re.swap(i, j); im.swap(i, j); }
    }
    let mut len = 2;
    while len <= N {
        for k in 0..len / 2 {
            let (s, c) = (-2.0 * PI * k as f32 / len as f32).sin_cos();
            for a in (k..N).step_by(len) {
                let b = a + len / 2;
                let (x, y) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                (re[b], im[b]) = (re[a] - x, im[a] - y);
                re[a] += x;
                im[a] += y;
            }
        }
        len *= 2;
    }
}
