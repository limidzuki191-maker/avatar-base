#![windows_subsystem = "windows"]
#![cfg_attr(feature = "fake-call", allow(dead_code))]

mod face;
mod feel;
mod sound;
mod voice;
mod words;

use std::{collections::VecDeque, fs, path::PathBuf, sync::Mutex, thread, time::{Duration, Instant}};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    ipc::Channel,
    menu::{CheckMenuItem, Menu, MenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
};
use windows::{
    core::w,
    Win32::{
        Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, POINT, RECT},
        System::Threading::CreateMutexW,
        UI::{HiDpi::GetDpiForWindow, Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    },
};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Size { S, M, L }

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Kind { Bust, Waist }

#[derive(Serialize, Deserialize, Clone, Copy)]
#[serde(default)]
struct Settings {
    x: Option<f64>,
    size: Size,
    view: Kind,
    lag: [u64; 2], // на сколько мс задержать губы: по проводу или из колонок, в беспроводных наушниках
}

impl Default for Settings {
    fn default() -> Self { Self { x: None, size: Size::M, view: Kind::Bust, lag: [0, 150] } }
}

struct Avatar {
    hwnd: isize,
    dir: PathBuf,
    set: Settings,
    hidden: bool,
    // (мышь минус левый край окна, левый край в начале)
    drag: Option<(i32, i32)>,
    to: Option<Channel<Value>>,
}
type Shared = Mutex<Avatar>;

struct Items { sizes: [CheckMenuItem<Wry>; 3], views: [CheckMenuItem<Wry>; 2], toggle: MenuItem<Wry>, menu: Menu<Wry> }

const SIZES: [(&str, &str, Size); 3] = [("s", "Мелкий", Size::S), ("m", "Средний", Size::M), ("l", "Крупный", Size::L)];
const VIEWS: [(&str, &str, Kind); 2] = [("bust", "По грудь", Kind::Bust), ("waist", "По пояс", Kind::Waist)];

impl Avatar {
    fn hwnd(&self) -> HWND { HWND(self.hwnd as *mut _) }

    fn rect(&self) -> RECT {
        let mut r = RECT::default();
        let _ = unsafe { GetWindowRect(self.hwnd(), &mut r) };
        r
    }

    fn scale(&self) -> f64 { unsafe { GetDpiForWindow(self.hwnd()) as f64 / 96.0 } }

    fn send(&self, msg: Value) {
        if let Some(to) = &self.to { let _ = to.send(msg); }
    }

    /// Ставит окно низом на панель задач; `right` удерживает правый край.
    fn place(&self, right: Option<i32>) -> i32 {
        let (height, part) = match (self.set.view, self.set.size) {
            (Kind::Bust, Size::S) => (320.0, 997.0),
            (Kind::Bust, Size::M) => (420.0, 997.0),
            (Kind::Bust, Size::L) => (540.0, 997.0),
            (Kind::Waist, Size::S) => (380.0, 1452.0),
            (Kind::Waist, Size::M) => (490.0, 1452.0),
            (Kind::Waist, Size::L) => (620.0, 1452.0),
        };
        let s = self.scale();
        let w = (1080.0 / part * height * s).round() as i32;
        let h = (height * s).round() as i32;
        let work = work_area();
        let x = right.map(|r| r - w)
            .or(self.set.x.map(|x| x as i32))
            .unwrap_or(work.right + (20.0 * s).round() as i32 - w);
        let x = clamp_x(x, w, &work);
        // ASYNC: поток мыши держит замок и не должен ждать главный поток
        let _ = unsafe {
            SetWindowPos(self.hwnd(), None, x, work.bottom - h, w, h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS)
        };
        x
    }

    fn save(&self) {
        let tmp = self.dir.join("settings.tmp");
        if let Ok(text) = serde_json::to_vec(&self.set) {
            if fs::write(&tmp, text).is_ok() {
                let _ = fs::rename(&tmp, self.dir.join("settings.json"));
            }
        }
    }

    fn end_drag(&mut self) {
        if let Some((_, start)) = self.drag.take() {
            let x = self.rect().left;
            if x != start {
                self.set.x = Some(x as f64);
                self.save();
            }
        }
    }

    // не window.show(): tao показывает через SW_SHOW и может отнять ввод
    fn show(&self) {
        let _ = unsafe { ShowWindow(self.hwnd(), if self.hidden { SW_HIDE } else { SW_SHOWNOACTIVATE }) };
    }

    // не set_ignore_cursor_events: tao не знает, что окно показано, и спрятал бы его
    fn click_through(&self, on: bool) {
        let bits = (WS_EX_TRANSPARENT | WS_EX_LAYERED).0 as isize;
        unsafe {
            let ex = GetWindowLongPtrW(self.hwnd(), GWL_EXSTYLE);
            SetWindowLongPtrW(self.hwnd(), GWL_EXSTYLE, if on { ex | bits } else { ex & !bits });
        }
    }
}

fn work_area() -> RECT {
    let mut r = RECT::default();
    let _ = unsafe {
        SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut r as *mut _ as *mut _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0))
    };
    r
}

/// Не меньше половины окна остаётся на экране.
fn clamp_x(x: i32, w: i32, work: &RECT) -> i32 {
    x.clamp(work.left - w / 2, work.right - w / 2)
}

fn mouse_loop(app: AppHandle) {
    let mut last = None;
    let mut area = None;
    let mut checked = Instant::now();
    loop {
        let pause = {
            let state = app.state::<Shared>();
            let mut g = state.lock().unwrap();
            if g.drag.is_none() && (area.is_none() || checked.elapsed() >= Duration::from_secs(2)) {
                checked = Instant::now();
                let now = (work_area(), g.scale());
                if area.is_some_and(|a| a != now) { g.place(None); }
                area = Some(now);
            }
            let mut p = POINT::default();
            if g.hidden {
                last = None;
                200
            } else if unsafe { GetCursorPos(&mut p) }.is_err() {
                200
            } else {
                if let Some((grab, _)) = g.drag {
                    let r = g.rect();
                    let x = clamp_x(p.x - grab, r.right - r.left, &work_area());
                    if x != r.left {
                        let _ = unsafe {
                            SetWindowPos(g.hwnd(), None, x, r.top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS)
                        };
                    }
                    let button = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 { VK_RBUTTON } else { VK_LBUTTON };
                    if unsafe { GetAsyncKeyState(button.0 as i32) } >= 0 { g.end_drag(); }
                }
                let (r, s) = (g.rect(), g.scale());
                let at = ((p.x - r.left) as f64 / s, (p.y - r.top) as f64 / s);
                if g.to.is_some() && last != Some(at) {
                    last = Some(at);
                    g.send(json!({ "m": [at.0, at.1] }));
                }
                if g.drag.is_some() { 16 } else { 33 }
            }
        };
        thread::sleep(Duration::from_millis(pause));
    }
}

/// Голос из звонка → форма рта и слова. Поток слуха зовёт нас каждые 10 мс, пока идёт звонок.
fn ear(app: AppHandle) {
    let mut voice = voice::Voice::new();
    let mut queue = VecDeque::new();
    let (mut air, mut count) = (false, 0u32);
    let (mut half, mut last) = (voice::Mouth::default(), [0.0; 3]);
    let (mut mics, mut words) = (None, None);
    let hear = move |event: sound::Event| {
        let state = app.state::<Shared>();
        let chunk = match event {
            sound::Event::Samples(chunk) => chunk,
            sound::Event::Call(on) => {
                if on { air = sound::wireless(); }
                mics = on.then(sound::Mics::find);
                words = on.then(|| app.clone()).and_then(|app| words::start(move |said| {
                    app.state::<Shared>().lock().unwrap().send(said);
                }));
                queue.clear();
                (count, last) = (0, [0.0; 3]);
                return state.lock().unwrap().send(json!({ "v": last, "call": on }));
            }
        };
        let now = Instant::now();
        let m = voice.push(chunk);
        if let Some(words) = &words {
            let _ = words.try_send(chunk.iter().flat_map(|s| ((s * 32767.0) as i16).to_le_bytes()).collect());
        }
        count += 1;
        if count % 200 == 0 {
            air = sound::wireless();
            mics = Some(sound::Mics::find());
        }
        if count % 2 == 1 { half = m; return; }
        let g = state.lock().unwrap();
        let mean = [half.open + m.open, half.wide + m.wide, half.loud + m.loud].map(|v| (v * 500.0).round() / 1000.0);
        queue.push_back((now + Duration::from_millis(g.set.lag[air as usize]), mean));
        let mut due = None;
        while queue.front().is_some_and(|(at, _)| *at <= now) { due = queue.pop_front(); }
        if let Some((_, v)) = due {
            if v != last || v[2] > 0.0 { g.send(json!({ "v": v })); }
            last = v;
        }
        if let (0, Some(mics)) = (count % 6, &mics) { g.send(json!({ "u": mics.level() })); }
    };
    #[cfg(not(feature = "fake-call"))]
    sound::listen(None, hear);
    #[cfg(feature = "fake-call")]
    fake_call(hear);
}

/// Проверка без звонка: запись 16 кГц, 16 бит, моно идёт в программу в темпе разговора.
#[cfg(feature = "fake-call")]
fn fake_call(mut hear: impl FnMut(sound::Event) + Send + 'static) {
    let raw = fs::read(std::env::var("AVATAR_CALL").expect("нет AVATAR_CALL")).expect("нет записи");
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        hear(sound::Event::Call(true));
        let start = Instant::now();
        for (i, chunk) in raw.chunks_exact(320).enumerate() {
            thread::sleep((start + Duration::from_millis(10 * i as u64)).saturating_duration_since(Instant::now()));
            let samples: Vec<f32> = chunk.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
            hear(sound::Event::Samples(&samples));
        }
        hear(sound::Event::Call(false));
    });
}

#[tauri::command]
fn ready(state: State<Shared>, to: Channel<Value>) {
    let mut g = state.lock().unwrap();
    g.to = Some(to);
    g.send(json!({ "view": g.set.view }));
    if g.hidden { g.send(json!({ "hidden": true })); }
    g.show();
}

#[tauri::command]
fn shown(signs: State<Option<std::sync::Arc<face::Signs>>>, hidden: bool) {
    if let Some(signs) = signs.as_ref() { signs.answer(hidden); }
}

#[tauri::command]
fn hit(state: State<Shared>, over: bool) {
    state.lock().unwrap().click_through(!over);
}

#[tauri::command]
fn drag(state: State<Shared>, on: bool) {
    let mut g = state.lock().unwrap();
    if !on { return g.end_drag(); }
    let mut p = POINT::default();
    if unsafe { GetCursorPos(&mut p) }.is_ok() {
        let left = g.rect().left;
        g.drag = Some((p.x - left, left));
    }
}

// async: всплывающее меню из обработчика WebView2 синхронно открывать нельзя
#[tauri::command]
async fn menu(window: WebviewWindow, items: State<'_, Items>) -> Result<(), String> {
    let me = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let before = unsafe { GetForegroundWindow() }.0 as isize;
    let shown = window.popup_menu(&items.menu).map_err(|e| e.to_string());
    // меню делает аватар активным; возвращаем ввод программе, где работал человек
    unsafe {
        if GetForegroundWindow().0 as isize == me { let _ = SetForegroundWindow(HWND(before as *mut _)); }
    }
    shown
}

#[tauri::command]
fn chat() {
    let _ = std::process::Command::new("explorer.exe")
        .arg(sound::APP_OPEN)
        .spawn();
}

/// Пункт меню или щелчок по значку.
fn choose(app: &AppHandle, id: &str) {
    if id == "quit" { return app.exit(0); }
    let items = app.state::<Items>();
    let state = app.state::<Shared>();
    if let Some(later) = [("late", true), ("soon", false)].iter().find(|i| i.0 == id).map(|i| i.1) {
        let mut g = state.lock().unwrap();
        let lag = &mut g.set.lag[sound::wireless() as usize];
        *lag = if later { (*lag + 40).min(600) } else { lag.saturating_sub(40) };
        return g.save();
    }
    let (set, hidden) = {
        let mut g = state.lock().unwrap();
        if id == "toggle" {
            g.end_drag();
            g.hidden = !g.hidden;
            g.send(json!({ "hidden": g.hidden }));
            g.show();
        } else {
            let right = g.rect().right;
            if let Some(&(_, _, size)) = SIZES.iter().find(|i| i.0 == id) { g.set.size = size; }
            if let Some(&(_, _, view)) = VIEWS.iter().find(|i| i.0 == id) { g.set.view = view; }
            let x = g.place(Some(right));
            if g.set.x.is_some() { g.set.x = Some(x as f64); }
            g.send(json!({ "view": g.set.view }));
            g.save();
        }
        (g.set, g.hidden)
    };
    // замок уже отпущен: пункты меню переключают отметку сами, возвращаем верную
    for (item, i) in items.sizes.iter().zip(SIZES) { let _ = item.set_checked(set.size == i.2); }
    for (item, i) in items.views.iter().zip(VIEWS) { let _ = item.set_checked(set.view == i.2); }
    let _ = items.toggle.set_text(if hidden { "Показать" } else { "Скрыть" });
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let exe = std::env::current_exe()?;
    let dir = exe.parent().ok_or("нет папки программы")?.join("data");
    let _ = fs::create_dir_all(&dir);
    let set: Settings = fs::read(dir.join("settings.json"))
        .ok()
        .and_then(|t| serde_json::from_slice(&t).ok())
        .unwrap_or_default();

    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Аватар")
        .data_directory(dir.join("web"))
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focusable(false)
        .focused(false)
        .resizable(false)
        .visible(false)
        .build()?;
    let g = Avatar { hwnd: window.hwnd()?.0 as isize, dir, set, hidden: false, drag: None, to: None };
    g.place(None);
    // skip_taskbar не держится, когда окно показывают позже: делаем его служебным
    unsafe {
        let ex = GetWindowLongPtrW(g.hwnd(), GWL_EXSTYLE) & !(WS_EX_APPWINDOW.0 as isize);
        SetWindowLongPtrW(g.hwnd(), GWL_EXSTYLE, ex | WS_EX_TOOLWINDOW.0 as isize);
    }
    g.click_through(true);
    app.manage(Mutex::new(g));

    let check = |id: &str, text: &str, on: bool| CheckMenuItem::with_id(app, id, text, true, on, None::<&str>);
    let [s, m, l] = SIZES.map(|(id, text, v)| check(id, text, set.size == v));
    let sizes = [s?, m?, l?];
    let [b, w] = VIEWS.map(|(id, text, v)| check(id, text, set.view == v));
    let views = [b?, w?];
    let toggle = MenuItem::with_id(app, "toggle", "Скрыть", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[
        &Submenu::with_items(app, "Размер", true, &[&sizes[0], &sizes[1], &sizes[2]])?,
        &Submenu::with_items(app, "Вид", true, &[&views[0], &views[1]])?,
        &Submenu::with_items(app, "Губы под голос", true, &[
            &MenuItem::with_id(app, "late", "Спешат, сделать позже", true, None::<&str>)?,
            &MenuItem::with_id(app, "soon", "Отстают, сделать раньше", true, None::<&str>)?,
        ])?,
        &toggle,
        &MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?,
    ])?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().ok_or("нет значка")?.clone())
        .tooltip("Аватар")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                choose(tray.app_handle(), "toggle");
            }
        })
        .build(app)?;
    app.manage(Items { sizes, views, toggle, menu });

    let handle = app.handle().clone();
    thread::spawn(move || mouse_loop(handle));
    ear(app.handle().clone());
    let handle = app.handle().clone();
    app.manage(face::listen(move |name| handle.state::<Shared>().lock().unwrap().send(json!({ "feel": name }))));
    Ok(())
}

fn main() {
    match std::env::args().nth(1).as_deref() {
        Some("--words") => { words::serve(); return; }
        Some("--feel") => return feel::check(),
        _ => {}
    }
    // описатель не закрываем: мьютекс живёт, пока жив процесс
    let mutex = unsafe { CreateMutexW(None, false, w!("Local\\local.avatar.base")) };
    if mutex.is_err() || unsafe { GetLastError() } == ERROR_ALREADY_EXISTS { return; }

    tauri::Builder::default()
        .setup(setup)
        .on_menu_event(|app, event| choose(app, event.id().as_ref()))
        .invoke_handler(tauri::generate_handler![ready, shown, hit, drag, menu, chat])
        .run(tauri::generate_context!())
        .expect("Аватар не запустился");
}
