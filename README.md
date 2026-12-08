# Pocket Splitter

Split a song into an instrumental track and a vocal track right on your phone, in the browser. It runs the MDX-Net models from [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui) with the same settings UVR uses. Your audio never leaves your device.

**Open it:** https://rn-os.github.io/pocket-splitter/

## Using it

1. Open the link in Safari, then tap Share and **Add to Home Screen** to install it.
2. Pick a song (MP3, M4A or WAV), choose a model, and choose the 30-second test or the whole song.
3. Tap **Split vocals**, then play the two tracks and save either one as MP3 or WAV.

The first split with each model downloads that model (59 to 67 MB), so use Wi-Fi. After that it works offline. Keep the screen on while it runs.

## Models

| Model | UVR file | n_fft | dim_f | Size |
|---|---|---|---|---|
| Inst HQ 3 | UVR-MDX-NET-Inst_HQ_3.onnx | 6144 | 3072 | 67 MB |
| Inst HQ 5 | UVR-MDX-NET-Inst_HQ_5.onnx | 5120 | 2560 | 59 MB |

Each model file is split in two under `models/` to stay under GitHub's 50 MB file warning. The page joins the parts back together.

## How it works

- `dsp.js` does the STFT, inverse STFT and chunked demixing the way UVR's MDX-Net code does (hop 1024, 256 frames per chunk, periodic Hann window, lowest three bins zeroed).
- [ONNX Runtime Web](https://onnxruntime.ai/) runs the model, on the GPU through WebGPU where the browser has it, otherwise on the CPU through WebAssembly.
- The vocal track is the mix minus the model's instrumental output times UVR's compensation factor for that model.
- `sw.js` caches the app and models so it works offline.

Speed depends on the device. On a CPU, each 6-second slice of audio takes roughly half a minute, so the 30-second test is the quick way to hear the quality.

## Credits and licenses

- Models: trained by the Ultimate Vocal Remover core developers (Anjok07 and aufr33). UVR is MIT-licensed and asks that projects using its models credit UVR and its developers.
- ONNX Runtime Web: MIT, Microsoft.
- lamejs (MP3 encoding): LGPL-3.0. See `licenses/lamejs-LICENSE.txt`.
- Pocket Splitter's own code: MIT. See `LICENSE`.

Details are in `THIRD_PARTY_NOTICES.md`.
