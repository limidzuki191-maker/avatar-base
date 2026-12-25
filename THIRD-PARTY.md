# Third-party parts

The code, the sample character and the training phrases belong to this project and are released under the [MIT License](LICENSE). The ready-made archive in Releases also contains third-party parts. They are free, each with its own terms:

| Part | What it is for | License |
|---|---|---|
| [Vosk 0.3.45](https://github.com/alphacep/vosk-api) (`libvosk.dll`), with Kaldi, OpenFst and OpenBLAS inside | speech recognition | Apache 2.0, OpenBLAS is BSD |
| [vosk-model-small-ru-0.22](https://alphacephei.com/vosk/models) (`vosk/model`) | Russian speech | Apache 2.0 |
| [rubert-tiny2](https://huggingface.co/cointegrated/rubert-tiny2) by cointegrated (the weights are inside `vosk/feel.bin`, converted to another format) | the base of the feelings network | MIT |
| [GCC](https://gcc.gnu.org) (`libstdc++-6.dll`, `libgcc_s_seh-1.dll`), shipped with Vosk | needed by the Vosk library | GPL 3 with the runtime library exception |
| [MinGW-w64](https://www.mingw-w64.org) (`libwinpthread-1.dll`), shipped with Vosk | needed by the Vosk library | MIT and BSD |
| [Tauri](https://tauri.app), [windows-rs](https://github.com/microsoft/windows-rs), serde and other Rust packages, the full list is in `Cargo.lock` | the window and Windows itself | mostly MIT or Apache 2.0 |

The files of Vosk, its model and the libraries have not been changed.

ChatGPT is a product name of OpenAI. This project is not affiliated with OpenAI or endorsed by it.
