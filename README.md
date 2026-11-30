# Meopix

Generate 16x16 pixel sprites in your browser, free and unlimited. The model runs entirely on your device.

Live: https://meowpixai.vercel.app

## How it works

Meopix runs PixelQuill (61M params, autoregressive pixel-art model) in the browser with ONNX Runtime Web. No server, no API key, no account.

- The model files live on Hugging Face: [Meowqara/meopix-1-onnx](https://huggingface.co/Meowqara/meopix-1-onnx)
- On first visit, a pop-up downloads the model (about 246 MB, once, then cached)
- Type a prompt, hit Generate, and watch the sprite fill in pixel by pixel
- WebGPU is used when available, with a WASM fallback

## Tech

- Single static `index.html` — Tailwind via CDN, vanilla JavaScript
- `onnxruntime-web` 1.17.1 via CDN
- Design follows the Meowqara website: Plus Jakarta Sans, pastel watercolour, warm off-white

## Credit

Meopix is made by Meowqara. PixelQuill model by MahdiAlikhah ([pixelquill-61m](https://huggingface.co/MahdiAlikhah/pixelquill-61m)).
