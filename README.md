# International Photo Locator

A local forensic photo and video geolocation web application combining embedded EXIF/XMP/IPTC GPS extraction, NOAA solar & lunar chronolocation math, a 55-clue offline OSINT deduction workbench, and a **3-Stage Forensic AI Vision + OpenStreetMap Ground-Truth Pinpointing** pipeline.

## Quick Start

```powershell
npm install
npm run generate-samples
npm start
```

Or double-click `start.bat` on Windows, then open <http://127.0.0.1:3456>.

## Core Engines

1. **Multi-Stage Forensic AI Vision (`src/vision-locator.js` + `src/grounding.js`)**
   - **High-Res Multi-Crop & Video Keyframe Perception:** Uploads up to `2048px` full frames plus automatic `1:1` native-pixel zoom crops (for small house numbers, street signs, license plates, and wall sockets), or extracts **4 keyframes** across `.mp4` / `.webm` / `.mov` videos directly in the browser.
   - **8-Domain Forensic Analysis:** Examines sun/moon/shadows, brick bonds & roof tiles, **indoor hardware** (socket Types A–O, *Dreh-Kipp* tilt-and-turn vs. sash windows, pull-cord switches, radiators), roads/bollards/plates, character-level OCR, flora/soil, landmarks, and an explicit step-by-step elimination chain (`deductionChain`).
   - **Live OpenStreetMap (Photon) & Wikipedia Ground-Truth Snapping:** Queries real-world POI, storefront, street + house-number, and landmark databases with anti-false-snap country & distance guards to snap approximate AI coordinates directly onto the exact verified building node.
   - **Pass 2 Visual Verification:** Re-inspects the image against retrieved OpenStreetMap/Wikipedia records to resolve OCR digit ambiguities (e.g. `141` vs. `341`) and look-alike country traps.
   - Supports **Google Gemini Vision** (`gemini-3-flash-preview` with automatic fallback to `gemini-3.5-flash-lite`), **OpenAI Vision**, **OpenRouter**, and **Local Ollama**.

2. **Embedded EXIF / XMP / IPTC GPS Extraction (`src/extractor.js`)**
   - Supports `.jpg`, `.jpeg`, `.heic`, `.heif`, `.png`, `.tif`, `.tiff`, `.webp`, `.avif` across all 4 hemispheres (`N/S`, `E/W`), below-sea-level altitude, compass bearing, and embedded thumbnails.

3. **Solar & Lunar Chronolocation (`src/astronomy.js`)**
   - Computes exact solar elevation, azimuth, shadow bearing, shadow-to-height ratio, lunar phase, and hemisphere crescent tilt, plus a global **Solar Corridor Solver**.

4. **Offline 55-Clue OSINT Deduction Workbench (`src/clue-deducer.js`)**
   - Ranks ~40 countries offline across 7 categories including **Indoor, Sockets & Hardware**, **Bricks & Architecture**, **Sun & Moon**, **Roads**, **Infrastructure**, **Scripts**, and **Nature & Soil**.

## Testing

```powershell
npm test
```
