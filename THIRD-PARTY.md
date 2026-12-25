# Чужие части

Код, образец персонажа и фразы для обучения принадлежат проекту и распространяются по лицензии [MIT](LICENSE). Готовый архив из Releases содержит ещё и чужие части. Они бесплатные, условия у каждой свои:

| Часть | Для чего | Лицензия |
|---|---|---|
| [Vosk 0.3.45](https://github.com/alphacep/vosk-api) (`libvosk.dll`), внутри Kaldi, OpenFst и OpenBLAS | распознаёт речь | Apache 2.0, у OpenBLAS BSD |
| [vosk-model-small-ru-0.22](https://alphacephei.com/vosk/models) (`vosk/model`) | русская речь | Apache 2.0 |
| [rubert-tiny2](https://huggingface.co/cointegrated/rubert-tiny2), автор cointegrated (веса внутри `vosk/feel.bin`, переведены в другой формат) | основа сети чувств | MIT |
| [GCC](https://gcc.gnu.org) (`libstdc++-6.dll`, `libgcc_s_seh-1.dll`), идут вместе с Vosk | нужны библиотеке Vosk | GPL 3 с исключением для библиотек |
| [MinGW-w64](https://www.mingw-w64.org) (`libwinpthread-1.dll`), идёт вместе с Vosk | нужна библиотеке Vosk | MIT и BSD |
| [Tauri](https://tauri.app), [windows-rs](https://github.com/microsoft/windows-rs), serde и другие пакеты Rust, полный список в `Cargo.lock` | окно и работа с Windows | в основном MIT или Apache 2.0 |

Файлы Vosk, модели и библиотек не изменены.

ChatGPT — название продукта OpenAI. Проект с OpenAI не связан и ею не одобрен.
