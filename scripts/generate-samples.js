import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJpegWithExif } from '../src/jpeg-exif-builder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'samples');

const SAMPLES = [
  {
    filename: 'london-big-ben.jpg',
    color: [[18, 52, 96], [56, 128, 182], [218, 178, 120], [42, 54, 72]],
    make: 'Apple',
    model: 'iPhone 15 Pro',
    dateTimeOriginal: '2026:05:14 10:15:30',
    latitude: 51.500729,
    longitude: -0.124625,
    altitude: 15,
    imgDirection: 90
  },
  {
    filename: 'tokyo-tower.jpg',
    color: [[24, 20, 62], [185, 64, 82], [244, 146, 86], [28, 32, 52]],
    make: 'Sony',
    model: 'ILCE-7CM2',
    dateTimeOriginal: '2026:06:02 18:42:10',
    latitude: 35.658581,
    longitude: 139.745433,
    altitude: 26,
    imgDirection: 315
  },
  {
    filename: 'sydney-opera-house.jpg',
    color: [[12, 84, 148], [46, 168, 210], [232, 236, 238], [16, 76, 118]],
    make: 'Canon',
    model: 'EOS R6 Mark II',
    dateTimeOriginal: '2026:03:21 09:05:45',
    latitude: -33.856784,
    longitude: 151.215297,
    altitude: 8,
    imgDirection: 45
  },
  {
    filename: 'rio-christ-redeemer.jpg',
    color: [[20, 108, 142], [74, 178, 152], [44, 128, 84], [24, 62, 54]],
    make: 'Google',
    model: 'Pixel 9 Pro',
    dateTimeOriginal: '2026:07:19 15:20:00',
    latitude: -22.951916,
    longitude: -43.210487,
    altitude: 710,
    imgDirection: 180
  }
];

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  for (const sample of SAMPLES) {
    const buf = createJpegWithExif({
      width: 640,
      height: 400,
      color: sample.color,
      make: sample.make,
      model: sample.model,
      dateTimeOriginal: sample.dateTimeOriginal,
      latitude: sample.latitude,
      longitude: sample.longitude,
      altitude: sample.altitude,
      imgDirection: sample.imgDirection
    });
    const outPath = path.join(OUT_DIR, sample.filename);
    await fs.writeFile(outPath, buf);
    console.log(`Generated crisp 640x400 ${outPath} (${buf.length} bytes)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
