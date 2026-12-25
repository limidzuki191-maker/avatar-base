//! Звук одного приложения через process loopback и признак звонка.

use std::{sync::mpsc, thread, time::{Duration, Instant}};

// Какую программу слушает аватар. Чтобы подключить другую, поменяйте эти три строки: docs/how-it-works.md.
/// Файл программы, чей голос слушаем.
pub const APP_EXE: &str = "ChatGPT.exe";
/// Под этим именем Windows помнит, что программа включила микрофон: так аватар узнаёт о звонке.
pub const APP_MIC: &str = "OpenAI.Codex_2p2nqsd0c76g0";
/// Что открыть двойным щелчком по аватару.
#[allow(dead_code)] // проверка sound-check ничего не открывает
pub const APP_OPEN: &str = r"shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App";

use windows::{
    core::{w, IUnknown, Interface, Ref, Result, GUID, HSTRING},
    Win32::{
        Foundation::{CloseHandle, E_FAIL, HANDLE, PROPERTYKEY, WAIT_TIMEOUT},
        Media::Audio::{Endpoints::IAudioMeterInformation, *},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, StructuredStorage::PROPVARIANT, BLOB, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ},
            Diagnostics::ToolHelp::*,
            Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_QWORD},
            Threading::{CreateEventW, OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
            Variant::VT_BLOB,
        },
    },
};
use windows_core::implement;

pub enum Event<'a> { Samples(&'a [f32]), Call(bool) }

const CHUNK: usize = 160;
const STEP: Duration = Duration::from_millis(10);

/// Звук одного приложения вместе с дочерними процессами: моно, 16 кГц, куски по 10 мс (160 отсчётов).
/// Без pid — звук программы APP_EXE, и только пока идёт звонок.
pub fn listen(pid: Option<u32>, on: impl FnMut(Event) + Send + 'static) {
    thread::spawn(move || {
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let mut watch = Watch { on, always: pid.is_some(), call: false, next_call: Instant::now() };
        loop {
            watch.call();
            let target = Some(()).filter(|_| watch.wanted())
                .and_then(|_| pid.or_else(find_app))
                .and_then(|id| unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, id) }.ok().map(|h| (id, h)));
            let Some((id, process)) = target else {
                thread::sleep(Duration::from_millis(250));
                continue;
            };
            let result = capture(id, process, &mut watch);
            let _ = unsafe { CloseHandle(process) };
            if result.is_err() { thread::sleep(Duration::from_secs(1)); }
        }
    });
}

struct Watch<F> { on: F, always: bool, call: bool, next_call: Instant }

impl<F: FnMut(Event)> Watch<F> {
    fn wanted(&self) -> bool { self.always || self.call }

    fn call(&mut self) {
        if Instant::now() < self.next_call { return; }
        self.next_call = Instant::now() + Duration::from_millis(250);
        let now = mic_time(w!("LastUsedTimeStart")).is_some_and(|t| t > 0) && mic_time(w!("LastUsedTimeStop")) == Some(0);
        if now != self.call {
            self.call = now;
            (self.on)(Event::Call(now));
        }
    }
}

fn mic_time(name: windows::core::PCWSTR) -> Option<u64> {
    let key = HSTRING::from(format!(r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone\{APP_MIC}"));
    let mut value = 0u64;
    let mut size = 8u32;
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, &key, name, RRF_RT_REG_QWORD, None, Some(&mut value as *mut _ as *mut _), Some(&mut size))
    }
    .is_ok()
    .then_some(value)
}

/// Звук сейчас идёт в беспроводные наушники? Там он слышен позже, чем приходит к нам.
pub fn wireless() -> bool {
    const BUS: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 24 };
    let bus = || -> Result<String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED); // в потоке, где COM уже включён, ничего не меняет
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let store = devices.GetDefaultAudioEndpoint(eRender, eConsole)?.OpenPropertyStore(STGM_READ)?;
            Ok(store.GetValue(&BUS)?.to_string())
        }
    };
    bus().is_ok_and(|b| b.starts_with("BTH"))
}

/// Громкость микрофонов, пока ими пользуется программа звонка. Сам звук мы не берём: Windows отдаёт только уровень.
pub struct Mics(Vec<IAudioMeterInformation>);

// создаётся и используется только в потоке слуха
unsafe impl Send for Mics {}

impl Mics {
    pub fn find() -> Self {
        let all = || -> Result<Vec<IAudioMeterInformation>> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let list = devices.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
                Ok((0..list.GetCount()?).filter_map(|i| list.Item(i).ok()?.Activate(CLSCTX_ALL, None).ok()).collect())
            }
        };
        Self(all().unwrap_or_default())
    }

    /// Самый громкий микрофон, 0…1.
    pub fn level(&self) -> f32 {
        self.0.iter().filter_map(|m| unsafe { m.GetPeakValue() }.ok()).fold(0.0, f32::max)
    }
}

fn alive(process: HANDLE) -> bool {
    unsafe { WaitForSingleObject(process, 0) == WAIT_TIMEOUT }
}

/// Главный процесс APP_EXE: тот, чей родитель не APP_EXE.
fn find_app() -> Option<u32> {
    let mut found = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(APP_EXE) {
                found.push((entry.th32ProcessID, entry.th32ParentProcessID));
            }
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    found.iter().find(|p| !found.iter().any(|q| q.0 == p.1)).map(|p| p.0)
}

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Done(mpsc::Sender<()>);

impl IActivateAudioInterfaceCompletionHandler_Impl for Done_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }
}

fn activate(pid: u32) -> Result<IAudioClient> {
    let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: pid,
                ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
            },
        },
    };
    // ManuallyDrop: иначе PropVariantClear освободит блоб, лежащий на стеке
    let mut prop = std::mem::ManuallyDrop::new(PROPVARIANT::default());
    unsafe {
        let inner = &mut *prop.Anonymous.Anonymous;
        inner.vt = VT_BLOB;
        inner.Anonymous.blob = BLOB {
            cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
            pBlobData: &mut params as *mut _ as *mut u8,
        };
        let (tx, rx) = mpsc::channel();
        let handler: IActivateAudioInterfaceCompletionHandler = Done(tx).into();
        let operation = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*prop), &handler)?;
        rx.recv_timeout(Duration::from_secs(5)).map_err(|_| E_FAIL)?;
        let mut status = Default::default();
        let mut client: Option<IUnknown> = None;
        operation.GetActivateResult(&mut status, &mut client)?;
        status.ok()?;
        client.ok_or(E_FAIL)?.cast()
    }
}

/// Клиент с первым принятым форматом: (клиент, частота, каналы).
fn open(pid: u32) -> Result<(IAudioClient, u32, u16)> {
    let mut error = E_FAIL.into();
    for (rate, channels) in [(16_000u32, 1u16), (48_000, 2)] {
        let format = WAVEFORMATEX {
            wFormatTag: 3, // IEEE float
            nChannels: channels,
            nSamplesPerSec: rate,
            nAvgBytesPerSec: rate * channels as u32 * 4,
            nBlockAlign: channels * 4,
            wBitsPerSample: 32,
            cbSize: 0,
        };
        let client = activate(pid)?;
        let flags = AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM;
        match unsafe { client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 2_000_000, 0, &format, None) } {
            Ok(()) => return Ok((client, rate, channels)),
            Err(e) => error = e,
        }
    }
    Err(error)
}

/// Слушает, пока процесс жив и идёт звонок.
fn capture<F: FnMut(Event)>(pid: u32, process: HANDLE, watch: &mut Watch<F>) -> Result<()> {
    let (client, rate, channels) = open(pid)?;
    unsafe {
        let ready = CreateEventW(None, false, false, None)?;
        let result = (|| {
            client.SetEventHandle(ready)?;
            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;
            pump(&capture, ready, process, (rate / 16_000) as usize, channels as usize, watch)
        })();
        let _ = client.Stop();
        let _ = CloseHandle(ready);
        result
    }
}

unsafe fn pump<F: FnMut(Event)>(
    capture: &IAudioCaptureClient,
    ready: HANDLE,
    process: HANDLE,
    ratio: usize,
    channels: usize,
    watch: &mut Watch<F>,
) -> Result<()> {
    let mut out = Vec::new();
    let (mut sum, mut count) = (0.0f32, 0);
    let mut due = Instant::now();
    let mut next_alive = due;
    loop {
        WaitForSingleObject(ready, 10);
        while capture.GetNextPacketSize()? > 0 {
            let mut data = std::ptr::null_mut();
            let (mut frames, mut flags) = (0u32, 0u32);
            capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            let len = frames as usize * channels;
            let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
            let samples = (!silent && !data.is_null()).then(|| std::slice::from_raw_parts(data as *const f32, len));
            for i in 0..frames as usize {
                if let Some(s) = samples {
                    sum += s[i * channels..(i + 1) * channels].iter().sum::<f32>() / channels as f32;
                }
                count += 1;
                // shortcut: понижение частоты простым средним; речь распознаётся не хуже, чем с фильтром (проверено)
                if count == ratio {
                    out.push(sum / ratio as f32);
                    (sum, count) = (0.0, 0);
                }
            }
            capture.ReleaseBuffer(frames)?;
        }

        let mut used = 0;
        for chunk in out.chunks_exact(CHUNK) {
            (watch.on)(Event::Samples(chunk));
            used += CHUNK;
            due += STEP;
        }
        out.drain(..used);
        // пакетов нет — отдаём нули в темпе реального времени
        let now = Instant::now();
        due = due.max(now - Duration::from_millis(200));
        while now > due + Duration::from_millis(50) {
            (watch.on)(Event::Samples(&[0.0; CHUNK]));
            due += STEP;
        }

        watch.call();
        if !watch.wanted() { return Ok(()); }
        if now >= next_alive {
            next_alive = now + Duration::from_secs(2);
            if !alive(process) {
                return Ok(());
            }
        }
    }
}
