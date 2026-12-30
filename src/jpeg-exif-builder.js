/**
 * Pure-JS minimal valid baseline JPEG builder with compliant EXIF APP1 writer.
 * Supports solid-color JPEGs of arbitrary size plus Make, Model, DateTimeOriginal,
 * GPSLatitude/Ref, GPSLongitude/Ref, GPSAltitude/Ref, and GPSImgDirection/Ref.
 */

const DC_CODES = [
  [0b00, 2],
  [0b010, 3],
  [0b011, 3],
  [0b100, 3],
  [0b101, 3],
  [0b110, 3],
  [0b1110, 4],
  [0b11110, 5],
  [0b111110, 6],
  [0b1111110, 7],
  [0b11111110, 8],
  [0b111111110, 9]
];

class BitWriter {
  constructor() {
    this.bytes = [];
    this.acc = 0;
    this.bits = 0;
  }

  writeBits(val, count) {
    for (let i = count - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((val >> i) & 1);
      this.bits++;
      if (this.bits === 8) {
        this.bytes.push(this.acc);
        if (this.acc === 0xff) {
          this.bytes.push(0x00);
        }
        this.acc = 0;
        this.bits = 0;
      }
    }
  }

  flush() {
    if (this.bits > 0) {
      const pad = 8 - this.bits;
      this.acc = (this.acc << pad) | ((1 << pad) - 1);
      this.bytes.push(this.acc);
      if (this.acc === 0xff) {
        this.bytes.push(0x00);
      }
      this.acc = 0;
      this.bits = 0;
    }
    return Buffer.from(this.bytes);
  }
}

function encodeDcDiff(bw, diff) {
  if (diff === 0) {
    bw.writeBits(DC_CODES[0][0], DC_CODES[0][1]);
    return;
  }
  const abs = Math.abs(diff);
  let cat = 0;
  let tmp = abs;
  while (tmp > 0) {
    cat++;
    tmp >>= 1;
  }
  const [code, len] = DC_CODES[cat];
  bw.writeBits(code, len);
  const bits = diff > 0 ? abs : ((1 << cat) - 1 - abs);
  bw.writeBits(bits, cat);
}

function segment(marker, payload) {
  const buf = Buffer.alloc(4 + payload.length);
  buf.writeUInt16BE(marker, 0);
  buf.writeUInt16BE(payload.length + 2, 2);
  payload.copy(buf, 4);
  return buf;
}

/**
 * Generates a valid baseline YCbCr 4:4:4 JFIF JPEG.
 * Supports either a solid `[r, g, b]` color OR an array of vertical gradient stops `[[r1,g1,b1], [r2,g2,b2], ...]`
 * for crisp, high-resolution scenic sample images.
 */
export function createStrippedJpeg(width = 640, height = 400, color = [30, 58, 95]) {
  const isGradient = Array.isArray(color[0]);
  const stops = isGradient ? color : [color, color];

  function rgbAtBlockRow(by, totalRows) {
    if (!isGradient || stops.length < 2 || totalRows <= 1) return stops[0];
    const t = Math.max(0, Math.min(1, by / (totalRows - 1))) * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(t));
    const frac = t - idx;
    const a = stops[idx];
    const b = stops[idx + 1];
    return [
      Math.round(a[0] + (b[0] - a[0]) * frac),
      Math.round(a[1] + (b[1] - a[1]) * frac),
      Math.round(a[2] + (b[2] - a[2]) * frac)
    ];
  }

  function rgbToYCbCr(r, g, b) {
    return [
      Math.max(-128, Math.min(127, Math.round(0.299 * r + 0.587 * g + 0.114 * b - 128))),
      Math.max(-128, Math.min(127, Math.round(-0.168736 * r - 0.331264 * g + 0.5 * b))),
      Math.max(-128, Math.min(127, Math.round(0.5 * r - 0.418688 * g - 0.081312 * b)))
    ];
  }

  // Use DQT value 8 so DC coeff is simply the shifted sample value in [-128, 127]
  const qTable = Buffer.alloc(65);
  qTable[0] = 0; // table id 0, 8-bit precision
  qTable.fill(8, 1);

  const app0 = Buffer.from([
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01,                   // version 1.1
    0x00,                         // no units
    0x00, 0x01, 0x00, 0x01,       // X/Y density 1:1
    0x00, 0x00                    // no thumbnail
  ]);

  const sof0 = Buffer.from([
    0x08,                         // 8-bit sample precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03,                         // 3 components
    0x01, 0x11, 0x00,             // Y: 1x1 sampling, qtable 0
    0x02, 0x11, 0x00,             // Cb: 1x1 sampling, qtable 0
    0x03, 0x11, 0x00              // Cr: 1x1 sampling, qtable 0
  ]);

  const dcDht = Buffer.from([
    0x00, // DC class (0), id 0
    0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
  ]);

  const acDht = Buffer.from([
    0x10, // AC class (1), id 0
    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0x00  // EOB only
  ]);

  const sosHeader = Buffer.from([
    0x03,       // 3 components
    0x01, 0x00, // Y: DC 0, AC 0
    0x02, 0x00, // Cb: DC 0, AC 0
    0x03, 0x00, // Cr: DC 0, AC 0
    0x00, 0x3f, 0x00
  ]);

  const blocksX = Math.ceil(width / 8);
  const blocksY = Math.ceil(height / 8);

  const bw = new BitWriter();
  let prevY = 0;
  let prevCb = 0;
  let prevCr = 0;

  for (let by = 0; by < blocksY; by++) {
    const [r, g, b] = rgbAtBlockRow(by, blocksY);
    const [yVal, cbVal, crVal] = rgbToYCbCr(r, g, b);
    for (let bx = 0; bx < blocksX; bx++) {
      encodeDcDiff(bw, yVal - prevY);
      bw.writeBits(0, 1); // EOB
      encodeDcDiff(bw, cbVal - prevCb);
      bw.writeBits(0, 1); // EOB
      encodeDcDiff(bw, crVal - prevCr);
      bw.writeBits(0, 1); // EOB
      prevY = yVal;
      prevCb = cbVal;
      prevCr = crVal;
    }
  }
  const scanData = bw.flush();

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), // SOI
    segment(0xffe0, app0),
    segment(0xffdb, qTable),
    segment(0xffc0, sof0),
    segment(0xffc4, dcDht),
    segment(0xffc4, acDht),
    segment(0xffda, sosHeader),
    scanData,
    Buffer.from([0xff, 0xd9])  // EOI
  ]);
}

function toAsciiBuffer(str) {
  return Buffer.from(`${str}\0`, 'ascii');
}

function decimalToDmsRationals(decimal) {
  const abs = Math.abs(decimal);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  const secNum = Math.round(sec * 10000);
  const buf = Buffer.alloc(24);
  buf.writeUInt32BE(deg, 0);
  buf.writeUInt32BE(1, 4);
  buf.writeUInt32BE(min, 8);
  buf.writeUInt32BE(1, 12);
  buf.writeUInt32BE(secNum, 16);
  buf.writeUInt32BE(10000, 20);
  return buf;
}

function rationalBuffer(num, den = 100) {
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.round(Math.abs(num)), 0);
  buf.writeUInt32BE(den, 4);
  return buf;
}

/**
 * Serializes a single IFD starting at `startOffset` (relative to TIFF header).
 * `entries`: array of { tag, type, count, value: Buffer }.
 * Returns { buffer, size }.
 */
function buildIfd(entries, startOffset) {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const tableSize = 2 + sorted.length * 12 + 4; // count + entries + nextIFD(0)
  const extraParts = [];
  let extraOffset = startOffset + tableSize;

  const table = Buffer.alloc(tableSize);
  table.writeUInt16BE(sorted.length, 0);

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const pos = 2 + i * 12;
    table.writeUInt16BE(entry.tag, pos);
    table.writeUInt16BE(entry.type, pos + 2);
    table.writeUInt32BE(entry.count, pos + 4);

    if (entry.value.length <= 4) {
      entry.value.copy(table, pos + 8);
    } else {
      table.writeUInt32BE(extraOffset, pos + 8);
      extraParts.push(entry.value);
      extraOffset += entry.value.length;
    }
  }

  // nextIFD = 0
  table.writeUInt32BE(0, tableSize - 4);
  const buffer = Buffer.concat([table, ...extraParts]);
  return { buffer, size: buffer.length };
}

function makeLongBuffer(val) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(val >>> 0, 0);
  return b;
}

/**
 * Builds a compliant Big-Endian EXIF APP1 payload (`Exif\0\0` + TIFF header + IFDs).
 */
export function buildExifPayload(options = {}) {
  const {
    make,
    model,
    dateTimeOriginal,
    latitude,
    longitude,
    altitude,
    altitudeRef,
    imgDirection,
    imgDirectionRef = 'T'
  } = options;

  const hasExif = Boolean(dateTimeOriginal);
  const hasGps = typeof latitude === 'number' && Number.isFinite(latitude)
    && typeof longitude === 'number' && Number.isFinite(longitude);

  // TIFF header is 8 bytes: "MM" + 0x002A + offsetToIFD0 (8)
  const tiffHeader = Buffer.from([
    0x4d, 0x4d,             // Big-Endian ("MM")
    0x00, 0x2a,             // TIFF magic 42
    0x00, 0x00, 0x00, 0x08  // IFD0 starts at byte 8
  ]);

  const ifd0Entries = [];
  if (make) {
    const buf = toAsciiBuffer(make);
    ifd0Entries.push({ tag: 0x010f, type: 2, count: buf.length, value: buf });
  }
  if (model) {
    const buf = toAsciiBuffer(model);
    ifd0Entries.push({ tag: 0x0110, type: 2, count: buf.length, value: buf });
  }
  if (hasExif) {
    ifd0Entries.push({ tag: 0x8769, type: 4, count: 1, value: makeLongBuffer(0) });
  }
  if (hasGps) {
    ifd0Entries.push({ tag: 0x8825, type: 4, count: 1, value: makeLongBuffer(0) });
  }

  // First pass to know IFD0 size
  const ifd0Start = 8;
  const ifd0Draft = buildIfd(ifd0Entries, ifd0Start);
  let cursor = ifd0Start + ifd0Draft.size;

  let exifBuf = Buffer.alloc(0);
  let exifOffset = 0;
  if (hasExif) {
    exifOffset = cursor;
    const dtBuf = toAsciiBuffer(dateTimeOriginal);
    const exifIfd = buildIfd([
      { tag: 0x9003, type: 2, count: dtBuf.length, value: dtBuf }
    ], exifOffset);
    exifBuf = exifIfd.buffer;
    cursor += exifIfd.size;
  }

  let gpsBuf = Buffer.alloc(0);
  let gpsOffset = 0;
  if (hasGps) {
    gpsOffset = cursor;
    const latRef = Buffer.from(latitude >= 0 ? 'N\0' : 'S\0', 'ascii');
    const lonRef = Buffer.from(longitude >= 0 ? 'E\0' : 'W\0', 'ascii');

    const gpsEntries = [
      { tag: 0x0000, type: 1, count: 4, value: Buffer.from([2, 3, 0, 0]) },
      { tag: 0x0001, type: 2, count: 2, value: latRef },
      { tag: 0x0002, type: 5, count: 3, value: decimalToDmsRationals(latitude) },
      { tag: 0x0003, type: 2, count: 2, value: lonRef },
      { tag: 0x0004, type: 5, count: 3, value: decimalToDmsRationals(longitude) }
    ];

    if (typeof altitude === 'number' && Number.isFinite(altitude)) {
      const belowSea = altitudeRef === 1 || altitude < 0;
      gpsEntries.push({ tag: 0x0005, type: 1, count: 1, value: Buffer.from([belowSea ? 1 : 0]) });
      gpsEntries.push({ tag: 0x0006, type: 5, count: 1, value: rationalBuffer(Math.abs(altitude) * 100, 100) });
    }

    if (typeof imgDirection === 'number' && Number.isFinite(imgDirection)) {
      const normalized = ((imgDirection % 360) + 360) % 360;
      const refStr = imgDirectionRef === 'M' ? 'M\0' : 'T\0';
      gpsEntries.push({ tag: 0x0010, type: 2, count: 2, value: Buffer.from(refStr, 'ascii') });
      gpsEntries.push({ tag: 0x0011, type: 5, count: 1, value: rationalBuffer(normalized * 100, 100) });
    }

    const gpsIfd = buildIfd(gpsEntries, gpsOffset);
    gpsBuf = gpsIfd.buffer;
    cursor += gpsIfd.size;
  }

  // Patch pointer values in IFD0 and rebuild so offsets remain exact
  for (const entry of ifd0Entries) {
    if (entry.tag === 0x8769) entry.value = makeLongBuffer(exifOffset);
    if (entry.tag === 0x8825) entry.value = makeLongBuffer(gpsOffset);
  }
  const ifd0Final = buildIfd(ifd0Entries, ifd0Start);

  return Buffer.concat([
    Buffer.from('Exif\0\0', 'ascii'),
    tiffHeader,
    ifd0Final.buffer,
    exifBuf,
    gpsBuf
  ]);
}

/**
 * Generates a valid JPEG buffer with an injected EXIF APP1 segment right after SOI.
 */
export function createJpegWithExif(options = {}) {
  const {
    width = 640,
    height = 400,
    color = [30, 58, 95],
    ...exifOptions
  } = options;

  const baseJpeg = createStrippedJpeg(width, height, color);
  const exifPayload = buildExifPayload(exifOptions);
  const app1 = segment(0xffe1, exifPayload);

  // Inject APP1 immediately after SOI (0xFF 0xD8)
  return Buffer.concat([
    baseJpeg.subarray(0, 2),
    app1,
    baseJpeg.subarray(2)
  ]);
}
