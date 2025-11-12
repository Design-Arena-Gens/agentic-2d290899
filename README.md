## Image ➜ Video Studio

Convert a stack of PNG/JPEG/WebP/GIF images into a polished MP4 slideshow directly in your browser. Powered by Next.js (App Router) and FFmpeg.wasm – no server-side processing required.

### ✨ Highlights
- Drag-and-drop or multi-select file picker for images
- Adjustable clip durations with intuitive timeline controls
- Reorder clips instantly (move up/down)
- Choose from multiple resolutions (square, portrait, 720p, 1080p)
- 24/30/60 FPS encoding with H.264 output
- Client-side FFmpeg running fully offline once loaded

### 🚀 Getting Started

Install dependencies:
```bash
npm install
```

Run the development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to try the studio.

### 🛠️ How It Works
1. Load FFmpeg.wasm (first load can take a few seconds while the WebAssembly bundle downloads).
2. Drop images into the timeline, tweak duration per clip, and arrange the order.
3. Hit `Generate MP4`. Each image becomes a short video segment, then FFmpeg concatenates them into a single H.264 video.
4. Preview the result in the browser or download the generated file – all without uploading your media to a server.

### 📦 Build
```bash
npm run build
```

### 📄 License
MIT
