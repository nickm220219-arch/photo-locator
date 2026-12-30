import exifr from 'exifr';

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

function round(num, decimals = 6) {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

function toDmsString(value, posHem, negHem) {
  const hem = value >= 0 ? posHem : negHem;
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}° ${String(min).padStart(2, '0')}' ${sec.toFixed(2).padStart(5, '0')}" ${hem}`;
}

export function formatDMS(lat, lon) {
  const dmsLat = toDmsString(lat, 'N', 'S');
  const dmsLon = toDmsString(lon, 'E', 'W');
  return {
    dmsLat,
    dmsLon,
    dms: `${dmsLat}, ${dmsLon}`
  };
}

/**
 * Parses XMP GPS coordinate strings such as:
 *   "35,39.5148N"
 *   "35,39,30.89N"
 *   "0,7.4775W"
 *   "33,51,24.42S"
 */
export function parseXmpCoordinate(str) {
  if (typeof str === 'number' && Number.isFinite(str)) return str;
  if (typeof str !== 'string') return null;
  const trimmed = str.trim();
  const match = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*([NSEW])?$/i);
  if (!match) return null;

  const deg = parseFloat(match[1]);
  const min = parseFloat(match[2]);
  const sec = match[3] ? parseFloat(match[3]) : 0;
  const hem = match[4] ? match[4].toUpperCase() : null;

  if (![deg, min, sec].every(Number.isFinite)) return null;
  let result = Math.abs(deg) + min / 60 + sec / 3600;
  if (hem === 'S' || hem === 'W' || deg < 0) {
    result = -result;
  }
  return result;
}

function scanRawXmpCoordinates(buffer) {
  // Scan buffer for raw XML XMP tags (e.g., PNG iTXt chunk without eXIf)
  const text = buffer.toString('utf8');
  const latTag = text.match(/<exif:GPSLatitude[^>]*>([^<]+)<\/exif:GPSLatitude>/i)
    || text.match(/exif:GPSLatitude\s*=\s*"([^"]+)"/i);
  const lonTag = text.match(/<exif:GPSLongitude[^>]*>([^<]+)<\/exif:GPSLongitude>/i)
    || text.match(/exif:GPSLongitude\s*=\s*"([^"]+)"/i);

  if (!latTag || !lonTag) return null;

  const lat = parseXmpCoordinate(latTag[1]);
  const lon = parseXmpCoordinate(lonTag[1]);
  if (!isValidCoord(lat, lon)) return null;

  const latRefTag = text.match(/<exif:GPSLatitudeRef[^>]*>([^<]+)<\/exif:GPSLatitudeRef>/i);
  const lonRefTag = text.match(/<exif:GPSLongitudeRef[^>]*>([^<]+)<\/exif:GPSLongitudeRef>/i);
  const finalLat = latRefTag && latRefTag[1].trim().toUpperCase() === 'S' && lat > 0 ? -lat : lat;
  const finalLon = lonRefTag && lonRefTag[1].trim().toUpperCase() === 'W' && lon > 0 ? -lon : lon;

  const altTag = text.match(/<exif:GPSAltitude[^>]*>([^<]+)<\/exif:GPSAltitude>/i);
  const altRefTag = text.match(/<exif:GPSAltitudeRef[^>]*>([^<]+)<\/exif:GPSAltitudeRef>/i);
  let altitude = null;
  if (altTag) {
    const raw = altTag[1].trim();
    if (raw.includes('/')) {
      const [n, d] = raw.split('/').map(Number);
      if (Number.isFinite(n) && Number.isFinite(d) && d !== 0) altitude = n / d;
    } else {
      const v = parseFloat(raw);
      if (Number.isFinite(v)) altitude = v;
    }
  }
  const altitudeRef = altRefTag ? Number(altRefTag[1].trim()) : 0;

  return { lat: finalLat, lon: finalLon, altitude, altitudeRef, source: 'XMP-XML' };
}

function isValidCoord(lat, lon) {
  return typeof lat === 'number' && typeof lon === 'number'
    && Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90
    && lon >= -180 && lon <= 180;
}

function parseSingleDmsOrDecimal(part) {
  const s = part.trim();
  // DMS format: 35°39'30.89"N or 35 39 30.89 N
  const dms = s.match(/^([+-])?\s*(\d{1,3})\s*[°d\s]\s*(\d{1,2})\s*['′m\s]\s*(\d{1,2}(?:\.\d+)?)\s*["″s]?\s*([NSEW])?$/i);
  if (dms) {
    const sign = dms[1] === '-' ? -1 : 1;
    const deg = parseFloat(dms[2]);
    const min = parseFloat(dms[3]);
    const sec = parseFloat(dms[4]);
    const hem = dms[5] ? dms[5].toUpperCase() : null;
    if (min >= 60 || sec >= 60) return null;
    let val = deg + min / 60 + sec / 3600;
    if (hem === 'S' || hem === 'W' || sign < 0) val = -Math.abs(val);
    return { value: val, hem };
  }

  // Decimal format with optional hemisphere: "51.5007 N" or "-33.8568"
  const dec = s.match(/^([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSEW])?$/i);
  if (dec) {
    let val = parseFloat(dec[1]);
    const hem = dec[2] ? dec[2].toUpperCase() : null;
    if (!Number.isFinite(val)) return null;
    if (hem === 'S' || hem === 'W') val = -Math.abs(val);
    if (hem === 'N' || hem === 'E') val = Math.abs(val);
    return { value: val, hem };
  }

  return null;
}

/**
 * Parses international coordinate strings in decimal, signed, hemisphere, or DMS format.
 * Examples:
 *   "35.658581, 139.745433"
 *   "-33.8568 151.2153"
 *   "51.5007 N, 0.1246 W"
 *   "35°39'30.89\"N, 139°44'43.56\"E"
 */
export function parseCoordinateInput(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;

  let parts = null;
  if (text.includes(',')) {
    parts = text.split(',');
  } else {
    // Try matching two hemisphere-terminated tokens
    const hemPair = text.match(/^(.+?[NSEW])\s+(.+?[NSEW])$/i);
    if (hemPair) {
      parts = [hemPair[1], hemPair[2]];
    } else {
      // Whitespace-separated decimals
      const ws = text.split(/\s+/);
      if (ws.length === 2) parts = ws;
    }
  }

  if (!parts || parts.length !== 2) return null;
  const a = parseSingleDmsOrDecimal(parts[0]);
  const b = parseSingleDmsOrDecimal(parts[1]);
  if (!a || !b) return null;

  let lat = a.value;
  let lon = b.value;
  // Swap if first has E/W and second has N/S
  if ((a.hem === 'E' || a.hem === 'W') && (b.hem === 'N' || b.hem === 'S')) {
    lat = b.value;
    lon = a.value;
  }

  if (!isValidCoord(lat, lon)) return null;
  return { lat: round(lat, 6), lon: round(lon, 6) };
}

export function buildCoordinateDetails(lat, lon) {
  const rLat = round(lat, 6);
  const rLon = round(lon, 6);
  const { dms, dmsLat, dmsLon } = formatDMS(rLat, rLon);
  return {
    lat: rLat,
    lon: rLon,
    dms,
    dmsLat,
    dmsLon,
    geoUri: `geo:${rLat},${rLon}`,
    googleMapsUrl: `https://www.google.com/maps?q=${rLat},${rLon}`,
    openStreetMapUrl: `https://www.openstreetmap.org/?mlat=${rLat}&mlon=${rLon}#map=17/${rLat}/${rLon}`,
    appleMapsUrl: `https://maps.apple.com/?ll=${rLat},${rLon}&q=${rLat},${rLon}`
  };
}

function formatExposureTime(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) return `${round(seconds, 2)}s`;
  return `1/${Math.round(1 / seconds)}s`;
}

function formatDateValue(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString();
  }
  return String(val);
}

function degreesToCardinal(deg) {
  const normalized = ((deg % 360) + 360) % 360;
  return CARDINALS[Math.round(normalized / 22.5) % 16];
}

function readStringHint(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'object' && typeof value.value === 'string') return value.value.trim() || null;
  return null;
}

export async function extractPhotoMetadata(buffer, filename = 'photo.jpg', mimeType = 'image/jpeg') {
  let parsed = null;
  let parseError = null;

  try {
    parsed = await exifr.parse(buffer, {
      tiff: true,
      ifd0: true,
      exif: true,
      gps: true,
      xmp: true,
      iptc: true,
      mergeOutput: true
    });
  } catch (err) {
    parseError = err?.message || 'Unable to parse metadata';
  }

  let lat = null;
  let lon = null;
  let coordSource = null;
  let xmpRawFallback = null;

  if (parsed && isValidCoord(parsed.latitude, parsed.longitude)) {
    lat = parsed.latitude;
    lon = parsed.longitude;
    coordSource = 'EXIF';
  } else if (parsed && parsed.GPSLatitude && parsed.GPSLongitude) {
    const pLat = parseXmpCoordinate(parsed.GPSLatitude);
    const pLon = parseXmpCoordinate(parsed.GPSLongitude);
    if (isValidCoord(pLat, pLon)) {
      const latRef = String(parsed.GPSLatitudeRef || '').toUpperCase();
      const lonRef = String(parsed.GPSLongitudeRef || '').toUpperCase();
      lat = latRef === 'S' && pLat > 0 ? -pLat : pLat;
      lon = lonRef === 'W' && pLon > 0 ? -pLon : pLon;
      coordSource = 'XMP';
    }
  }

  if (!isValidCoord(lat, lon)) {
    xmpRawFallback = scanRawXmpCoordinates(buffer);
    if (xmpRawFallback) {
      lat = xmpRawFallback.lat;
      lon = xmpRawFallback.lon;
      coordSource = xmpRawFallback.source;
    }
  }

  let nullIslandWarning = false;
  if (isValidCoord(lat, lon) && Math.abs(lat) < 0.00001 && Math.abs(lon) < 0.00001) {
    nullIslandWarning = true;
    lat = null;
    lon = null;
    coordSource = null;
  }

  const hasLocation = isValidCoord(lat, lon);

  // Altitude handling (GPSAltitudeRef: 1 means below sea level; exifr returns Uint8Array([1]) for BYTE tag)
  let altitude = null;
  const rawAlt = parsed?.GPSAltitude ?? xmpRawFallback?.altitude;
  const rawAltRef = parsed?.GPSAltitudeRef ?? xmpRawFallback?.altitudeRef ?? 0;
  const altRefVal = (rawAltRef && typeof rawAltRef === 'object' && '0' in rawAltRef)
    ? rawAltRef[0]
    : rawAltRef;
  if (typeof rawAlt === 'number' && Number.isFinite(rawAlt)) {
    const belowSeaLevel = altRefVal === 1 || altRefVal === '1' || rawAlt < 0;
    const meters = round(belowSeaLevel ? -Math.abs(rawAlt) : Math.abs(rawAlt), 1);
    altitude = {
      meters,
      feet: round(meters * 3.28084, 1),
      belowSeaLevel: meters < 0
    };
  }

  // Compass direction
  let direction = null;
  if (typeof parsed?.GPSImgDirection === 'number' && Number.isFinite(parsed.GPSImgDirection)) {
    const degrees = round(((parsed.GPSImgDirection % 360) + 360) % 360, 1);
    const refRaw = String(parsed.GPSImgDirectionRef || 'T').trim().toUpperCase();
    direction = {
      degrees,
      ref: refRaw === 'M' ? 'Magnetic North' : 'True North',
      cardinal: degreesToCardinal(degrees)
    };
  }

  // Accuracy
  let accuracy = null;
  if (typeof parsed?.GPSHPositioningError === 'number' && Number.isFinite(parsed.GPSHPositioningError)) {
    accuracy = { meters: round(parsed.GPSHPositioningError, 1), type: 'HPositioningError' };
  } else if (typeof parsed?.GPSDOP === 'number' && Number.isFinite(parsed.GPSDOP)) {
    accuracy = { meters: round(parsed.GPSDOP, 2), type: 'DOP' };
  }

  // Timestamp
  const timestamp = {
    takenAt: formatDateValue(parsed?.DateTimeOriginal || parsed?.CreateDate || parsed?.ModifyDate),
    offset: readStringHint(parsed?.OffsetTimeOriginal || parsed?.OffsetTime),
    gpsDate: readStringHint(parsed?.GPSDateStamp),
    gpsTime: Array.isArray(parsed?.GPSTimeStamp)
      ? parsed.GPSTimeStamp.map((n) => String(Math.floor(n)).padStart(2, '0')).join(':')
      : readStringHint(parsed?.GPSTimeStamp)
  };

  // Camera info
  const camera = {
    make: readStringHint(parsed?.Make),
    model: readStringHint(parsed?.Model),
    lens: readStringHint(parsed?.LensModel),
    focalLength: typeof parsed?.FocalLength === 'number' ? `${round(parsed.FocalLength, 1)}mm` : null,
    aperture: typeof parsed?.FNumber === 'number' ? `f/${round(parsed.FNumber, 1)}` : null,
    exposureTime: formatExposureTime(parsed?.ExposureTime),
    iso: typeof parsed?.ISO === 'number' ? parsed.ISO : null,
    software: readStringHint(parsed?.Software),
    width: parsed?.ExifImageWidth || parsed?.ImageWidth || null,
    height: parsed?.ExifImageHeight || parsed?.ImageHeight || null
  };

  // Non-GPS text location hints (IPTC/XMP)
  const metadataHints = {
    city: readStringHint(parsed?.City || parsed?.['Iptc4xmpCore:City']),
    state: readStringHint(parsed?.State || parsed?.['Province-State'] || parsed?.['Iptc4xmpCore:ProvinceState']),
    country: readStringHint(parsed?.Country || parsed?.['Country-PrimaryLocationName'] || parsed?.['Iptc4xmpCore:CountryName']),
    countryCode: readStringHint(parsed?.CountryCode || parsed?.['Country-PrimaryLocationCode'] || parsed?.['Iptc4xmpCore:CountryCode']),
    sublocation: readStringHint(parsed?.Sublocation || parsed?.Location || parsed?.['Sub-location'])
  };
  const hasHints = Object.values(metadataHints).some(Boolean);

  const hasCameraMetadata = Boolean(
    camera.make || camera.model || camera.lens || camera.iso || camera.software || timestamp.takenAt
  );

  // Extract embedded thumbnail (crucial for HEIC/TIFF previews in browsers)
  let thumbnailDataUrl = null;
  try {
    const thumb = await exifr.thumbnail(buffer);
    if (thumb && thumb.length > 0) {
      thumbnailDataUrl = `data:image/jpeg;base64,${Buffer.from(thumb).toString('base64')}`;
    }
  } catch {
    // Ignore missing/unsupported embedded thumbnails
  }

  let diagnostic;
  if (hasLocation) {
    diagnostic = `GPS coordinates extracted from photo metadata (${coordSource})`;
  } else if (nullIslandWarning) {
    diagnostic = 'Coordinates reported as (0, 0) ("Null Island"), which usually indicates invalid or cleared GPS metadata.';
  } else if (parseError && !parsed) {
    diagnostic = `Could not read metadata (${parseError}). The file may be corrupted or an unsupported format.`;
  } else if (hasCameraMetadata) {
    diagnostic = 'Camera metadata found, but no GPS coordinates were recorded (Location Services may have been disabled).';
  } else {
    diagnostic = 'No metadata found — image may have been stripped by a messaging app, social media platform, or screenshot tool.';
  }

  return {
    filename,
    mimeType,
    sizeBytes: buffer.length,
    hasLocation,
    coordSource,
    nullIslandWarning,
    coordinates: hasLocation ? buildCoordinateDetails(lat, lon) : null,
    altitude,
    direction,
    accuracy,
    timestamp,
    camera,
    metadataHints: hasHints ? metadataHints : null,
    thumbnailDataUrl,
    diagnostic
  };
}
