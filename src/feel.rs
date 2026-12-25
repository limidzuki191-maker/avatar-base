//! Чувство по смыслу фразы: маленькая сеть rubert-tiny2 (три слоя), доученная на фразах в стиле помощника.
//! Файл vosk/feel.bin делает tools/teach_feel.py; порядок чисел там и здесь один. На выходе шесть оценок для ui/feel.js.

use std::{collections::HashMap, path::Path};

const D: usize = 312; // чисел на слово
const H: usize = 12; // головок внимания
const K: usize = D / H;
const M: usize = 600;
const MAX: usize = 128; // кусочков слов во фразе вместе с началом и концом

struct Lin { w: Vec<f32>, b: Vec<f32> }
struct Norm { w: Vec<f32>, b: Vec<f32> }
struct Layer { q: Lin, k: Lin, v: Lin, o: Lin, n1: Norm, up: Lin, down: Lin, n2: Norm }

pub struct Feel {
    vocab: HashMap<String, u32>,
    size: Vec<f32>, // масштаб строки: сами числа лежат по одному байту, так сеть втрое меньше
    words: Vec<i8>,
    place: Vec<f32>,
    norm: Norm,
    layers: Vec<Layer>,
    mean: Vec<f32>,
    scale: Vec<f32>,
    head: Lin,
}

/// Для tools/teach_feel.py --verify: фразы строками на входе, оценки на выходе.
pub fn check() {
    let Some(feel) = Feel::load(Path::new("feel.bin")) else { return };
    for line in std::io::stdin().lines().map_while(Result::ok) { println!("{}", feel.think(&line).map(|z| format!("{z:.5}")).join(" ")); }
}

struct File<'a>(&'a [u8]);

impl File<'_> {
    fn bytes(&mut self, n: usize) -> Option<&[u8]> {
        let (a, b) = self.0.split_at_checked(n)?;
        self.0 = b;
        Some(a)
    }
    fn floats(&mut self, n: usize) -> Option<Vec<f32>> {
        Some(self.bytes(n * 4)?.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
    }
    fn lin(&mut self, from: usize, to: usize) -> Option<Lin> { Some(Lin { w: self.floats(from * to)?, b: self.floats(to)? }) }
    fn norm(&mut self) -> Option<Norm> { Some(Norm { w: self.floats(D)?, b: self.floats(D)? }) }
}

impl Feel {
    pub fn load(path: &Path) -> Option<Self> {
        let raw = std::fs::read(path).ok()?;
        let mut f = File(&raw);
        let len = u32::from_le_bytes(f.bytes(4)?.try_into().ok()?) as usize;
        let list = std::str::from_utf8(f.bytes(len)?).ok()?.to_owned();
        let vocab: HashMap<String, u32> = list.split('\n').enumerate().map(|(i, w)| (w.to_owned(), i as u32)).collect();
        let n = list.split('\n').count();
        let size = f.floats(n)?;
        let words = f.bytes(n * D)?.iter().map(|&b| b as i8).collect();
        let (place, norm) = (f.floats(MAX * D)?, f.norm()?);
        let mut layers = Vec::new();
        for _ in 0..3 {
            layers.push(Layer {
                q: f.lin(D, D)?, k: f.lin(D, D)?, v: f.lin(D, D)?, o: f.lin(D, D)?, n1: f.norm()?,
                up: f.lin(D, M)?, down: f.lin(M, D)?, n2: f.norm()?,
            });
        }
        Some(Self { vocab, size, words, place, norm, layers, mean: f.floats(6 * D)?, scale: f.floats(6 * D)?, head: f.lin(6 * D, 6)? })
    }

    /// Слова, как их пишет распознаватель, → номера кусочков из словаря сети.
    fn pieces(&self, text: &str) -> Vec<u32> {
        let id = |s: &str| self.vocab.get(s).copied();
        let unknown = id("[UNK]").unwrap_or(0);
        let mut out = vec![id("[CLS]").unwrap_or(0)];
        let text = text.to_lowercase().replace('ё', "е");
        for word in text.split(|c: char| !(('а'..='я').contains(&c) || c.is_ascii_lowercase())).filter(|w| !w.is_empty()) {
            let (mut rest, mut got) = (word, Vec::new());
            while !rest.is_empty() {
                let mark = if got.is_empty() { "" } else { "##" };
                let found = rest.char_indices().map(|(i, c)| i + c.len_utf8()).rev().find_map(|end| Some((end, id(&format!("{mark}{}", &rest[..end]))?)));
                let Some((end, n)) = found else { got = vec![unknown]; break };
                got.push(n);
                rest = &rest[end..];
            }
            out.extend(got);
        }
        out.truncate(MAX - 1);
        out.push(id("[SEP]").unwrap_or(0));
        out
    }

    /// Оценки: спокойно, радость, сочувствие, удивление, насмешка, сомнение (до softmax, без подсказки списка слов).
    pub fn think(&self, text: &str) -> [f32; 6] {
        let ids = self.pieces(text);
        let n = ids.len();
        let mut h: Vec<f32> = ids.iter().enumerate().flat_map(|(at, &id)| {
            let (row, place) = (&self.words[id as usize * D..][..D], &self.place[at * D..][..D]);
            let size = self.size[id as usize];
            row.iter().zip(place).map(move |(&w, p)| w as f32 * size + p)
        }).collect();
        self.norm.apply(&mut h);
        let mut print = Vec::with_capacity(6 * D);
        for l in &self.layers {
            let (q, k, v) = (l.q.apply(&h), l.k.apply(&h), l.v.apply(&h));
            let mut mixed = vec![0f32; n * D];
            for head in 0..H {
                let part = |x: &'_ [f32], i: usize| -> [f32; K] { x[i * D + head * K..][..K].try_into().unwrap() };
                for i in 0..n {
                    let qi = part(&q, i);
                    let mut a: Vec<f32> = (0..n).map(|j| product(&qi, &part(&k, j)) / (K as f32).sqrt()).collect();
                    let top = a.iter().copied().fold(f32::MIN, f32::max);
                    a.iter_mut().for_each(|x| *x = (*x - top).exp());
                    let sum: f32 = a.iter().sum();
                    let out = &mut mixed[i * D + head * K..][..K];
                    for (j, x) in a.iter().enumerate() {
                        for (o, v) in out.iter_mut().zip(part(&v, j)) { *o += x / sum * v; }
                    }
                }
            }
            add(&mut h, &l.o.apply(&mixed));
            l.n1.apply(&mut h);
            let mut wide = l.up.apply(&h);
            wide.iter_mut().for_each(|x| *x = gelu(*x));
            add(&mut h, &l.down.apply(&wide));
            l.n2.apply(&mut h);
            print.extend_from_slice(&h[..D]);
            print.extend((0..D).map(|i| (0..n).map(|w| h[w * D + i]).sum::<f32>() / n as f32));
        }
        for ((x, m), s) in print.iter_mut().zip(&self.mean).zip(&self.scale) { *x = (*x - m) * s; }
        self.head.apply(&print).try_into().unwrap()
    }
}

impl Lin {
    fn apply(&self, x: &[f32]) -> Vec<f32> {
        let from = self.w.len() / self.b.len();
        x.chunks_exact(from).flat_map(|row| self.w.chunks_exact(from).zip(&self.b).map(move |(w, b)| product(w, row) + b)).collect()
    }
}

impl Norm {
    fn apply(&self, x: &mut [f32]) {
        for row in x.chunks_exact_mut(D) {
            let mean = row.iter().sum::<f32>() / D as f32;
            let k = 1.0 / (row.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / D as f32 + 1e-12).sqrt();
            for ((v, w), b) in row.iter_mut().zip(&self.w).zip(&self.b) { *v = (*v - mean) * k * w + b; }
        }
    }
}

fn add(x: &mut [f32], y: &[f32]) { x.iter_mut().zip(y).for_each(|(a, b)| *a += b); }

/// Восемь сумм сразу: так процессор складывает по восемь чисел за раз.
fn product(a: &[f32], b: &[f32]) -> f32 {
    let (mut s, n) = ([0f32; 8], a.len() / 8 * 8);
    for (x, y) in a.chunks_exact(8).zip(b.chunks_exact(8)) {
        for i in 0..8 { s[i] += x[i] * y[i]; }
    }
    s.iter().sum::<f32>() + a[n..].iter().zip(&b[n..]).map(|(x, y)| x * y).sum::<f32>()
}

/// Та же формула, что в tools/teach_feel.py.
fn gelu(x: f32) -> f32 {
    let t = 1.0 / (1.0 + 0.3275911 * std::f32::consts::FRAC_1_SQRT_2 * x.abs());
    let y = 1.0 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * (-x * x / 2.0).exp();
    x * 0.5 * (1.0 + x.signum() * y)
}
