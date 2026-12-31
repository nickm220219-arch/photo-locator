import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJpegWithExif, createStrippedJpeg } from '../src/jpeg-exif-builder.js';
import {
  extractPhotoMetadata,
  parseCoordinateInput,
  parseXmpCoordinate
} from '../src/extractor.js';
import {
  getSolarPosition,
  getLunarPosition,
  solveSolarCorridor,
  haversineKm
} from '../src/astronomy.js';
import { deduceLocationFromClues } from '../src/clue-deducer.js';
import {
  computePrecisionMetrics,
  matchDetectedBrands
} from '../src/brand-intelligence.js';
import { groundVisionCandidates, isGenericChainCandidate } from '../src/grounding.js';
import {
  analyzePhotoVisually,
  runForensicVisualPipeline,
  parseVisionResponse,
  detectConfiguredProvider,
  chatResearchWithLightGemini,
  LIGHT_GEMINI_MODEL
} from '../src/vision-locator.js';
import {
  addTrainingFeedback,
  getTrainingStats,
  deleteTrainingEntry,
  retrieveRelevantTrainingMemory
} from '../src/training-store.js';
import {
  harvestPassiveKnowledgeForPlace,
  retrieveRelevantPassiveKnowledge,
  buildGoogleStreetViewUrl
} from '../src/passive-learner.js';
import { createStorageVault } from '../src/storage-vault.js';
import { createApp } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(__dirname, '..', 'public', 'samples');

function createMinimalPngWithXmp(xmpXml) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function chunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    return Buffer.concat([lenBuf, typeBuf, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const itxtData = Buffer.concat([
    Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'ascii'),
    Buffer.from(xmpXml, 'utf8')
  ]);

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('iTXt', itxtData),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

test('extracts EXIF GPS accurately across all 4 hemispheres', async () => {
  const cases = [
    { name: 'london.jpg', lat: 51.500729, lon: -0.124625, alt: 15, dir: 90, make: 'Apple', model: 'iPhone 15 Pro' },
    { name: 'tokyo.jpg', lat: 35.658581, lon: 139.745433, alt: 26, dir: 315, make: 'Sony', model: 'ILCE-7CM2' },
    { name: 'sydney.jpg', lat: -33.856784, lon: 151.215297, alt: 8, dir: 45, make: 'Canon', model: 'EOS R6 Mark II' },
    { name: 'rio.jpg', lat: -22.951916, lon: -43.210487, alt: 710, dir: 180, make: 'Google', model: 'Pixel 9 Pro' }
  ];

  for (const c of cases) {
    const buf = createJpegWithExif({
      make: c.make,
      model: c.model,
      dateTimeOriginal: '2026:06:15 14:30:00',
      latitude: c.lat,
      longitude: c.lon,
      altitude: c.alt,
      imgDirection: c.dir
    });

    const meta = await extractPhotoMetadata(buf, c.name, 'image/jpeg');
    assert.equal(meta.hasLocation, true, `${c.name} should have location`);
    assert.ok(Math.abs(meta.coordinates.lat - c.lat) < 0.0001, `${c.name} lat mismatch: ${meta.coordinates.lat}`);
    assert.ok(Math.abs(meta.coordinates.lon - c.lon) < 0.0001, `${c.name} lon mismatch: ${meta.coordinates.lon}`);
    assert.ok(Math.abs(meta.altitude.meters - c.alt) < 0.5, `${c.name} alt mismatch: ${meta.altitude.meters}`);
    assert.equal(meta.altitude.belowSeaLevel, false);
    assert.ok(Math.abs(meta.direction.degrees - c.dir) < 0.5, `${c.name} dir mismatch: ${meta.direction.degrees}`);
    assert.equal(meta.camera.make, c.make);
    assert.equal(meta.camera.model, c.model);
    assert.ok(meta.timestamp.takenAt, `${c.name} should have takenAt timestamp`);
  }
});

test('handles below-sea-level altitude (GPSAltitudeRef = 1)', async () => {
  const buf = createJpegWithExif({
    make: 'Nikon',
    model: 'Z8',
    latitude: 31.559029,
    longitude: 35.47319,
    altitude: 430,
    altitudeRef: 1
  });

  const meta = await extractPhotoMetadata(buf, 'dead-sea.jpg', 'image/jpeg');
  assert.equal(meta.hasLocation, true);
  assert.equal(meta.altitude.belowSeaLevel, true);
  assert.ok(meta.altitude.meters < -429 && meta.altitude.meters > -431);
});

test('reports clear diagnostic for stripped JPEG without EXIF', async () => {
  const buf = createStrippedJpeg(64, 64, [20, 40, 80]);
  const meta = await extractPhotoMetadata(buf, 'stripped.jpg', 'image/jpeg');
  assert.equal(meta.hasLocation, false);
  assert.equal(meta.coordinates, null);
  assert.match(meta.diagnostic, /stripped|no metadata/i);
});

test('reports clear diagnostic when camera metadata exists without GPS', async () => {
  const buf = createJpegWithExif({
    make: 'Fujifilm',
    model: 'X-T5',
    dateTimeOriginal: '2026:04:10 08:00:00'
  });
  const meta = await extractPhotoMetadata(buf, 'no-gps.jpg', 'image/jpeg');
  assert.equal(meta.hasLocation, false);
  assert.equal(meta.camera.model, 'X-T5');
  assert.match(meta.diagnostic, /no gps|disabled/i);
});

test('extracts coordinates via XMP XML fallback in PNG', async () => {
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
    <x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/">
          <exif:GPSLatitude>35,39.5148N</exif:GPSLatitude>
          <exif:GPSLongitude>139,44.7260E</exif:GPSLongitude>
          <exif:GPSAltitude>30/1</exif:GPSAltitude>
          <exif:GPSAltitudeRef>0</exif:GPSAltitudeRef>
        </rdf:Description>
      </rdf:RDF>
    </x:xmpmeta>`;
  const png = createMinimalPngWithXmp(xmp);
  const meta = await extractPhotoMetadata(png, 'xmp-tokyo.png', 'image/png');
  assert.equal(meta.hasLocation, true);
  assert.ok(Math.abs(meta.coordinates.lat - 35.65858) < 0.001);
  assert.ok(Math.abs(meta.coordinates.lon - 139.74543) < 0.001);
});

test('parses decimal, hemisphere, and DMS coordinate inputs', () => {
  const dec = parseCoordinateInput('35.658581, 139.745433');
  assert.deepEqual(dec, { lat: 35.658581, lon: 139.745433 });

  const hem = parseCoordinateInput('51.5007 N, 0.1246 W');
  assert.deepEqual(hem, { lat: 51.5007, lon: -0.1246 });

  const dms = parseCoordinateInput('35°39\'30.89"N, 139°44\'43.56"E');
  assert.ok(dms);
  assert.ok(Math.abs(dms.lat - 35.658581) < 0.0001);
  assert.ok(Math.abs(dms.lon - 139.745433) < 0.0001);

  assert.ok(Math.abs(parseXmpCoordinate('33,51,24.42S') - (-33.856783)) < 0.0001);
  assert.equal(parseCoordinateInput('SW1A 0AA'), null);
});

test('computes solar/lunar positions, solar corridor, and haversine distance accurately', () => {
  // London summer solstice solar noon (approx 12:02 UTC on June 21) -> Sun due South (~180°), shadow North (~0°)
  const londonSun = getSolarPosition('2026-06-21T12:02:00Z', 51.5007, -0.1246);
  assert.ok(londonSun.altitudeDeg > 60 && londonSun.altitudeDeg < 64, `Unexpected London elev: ${londonSun.altitudeDeg}`);
  assert.ok(Math.abs(londonSun.azimuthDeg - 180) < 4, `Unexpected London az: ${londonSun.azimuthDeg}`);
  assert.equal(londonSun.isDaylight, true);

  // Sydney summer solstice solar noon (approx 01:55 UTC on Dec 21) -> Sun due North (~0° / 360°)
  const sydneySun = getSolarPosition('2026-12-21T01:55:00Z', -33.8568, 151.2153);
  assert.ok(sydneySun.altitudeDeg > 75 && sydneySun.altitudeDeg < 82, `Unexpected Sydney elev: ${sydneySun.altitudeDeg}`);
  const sydneyDistToNorth = Math.min(sydneySun.azimuthDeg, 360 - sydneySun.azimuthDeg);
  assert.ok(sydneyDistToNorth < 6, `Unexpected Sydney az: ${sydneySun.azimuthDeg}`);

  // Lunar phase & hemisphere orientation
  const northMoon = getLunarPosition('2026-06-21T12:00:00Z', 51.5);
  const southMoon = getLunarPosition('2026-06-21T12:00:00Z', -33.8);
  assert.ok(northMoon.illuminationPct >= 0 && northMoon.illuminationPct <= 100);
  assert.ok(northMoon.phaseName.length > 0);
  assert.match(northMoon.hemisphereOrientation, /Northern Hemisphere/);
  assert.match(southMoon.hemisphereOrientation, /Southern Hemisphere/);

  // Solar corridor solver recovers near London
  const corridor = solveSolarCorridor({
    date: '2026-06-21T12:02:00Z',
    observedShadowBearing: londonSun.shadowBearingDeg,
    observedSunElevation: londonSun.altitudeDeg,
    toleranceDeg: 10
  });
  assert.ok(corridor.matches.length > 0);
  const nearLondon = corridor.matches.some((m) => Math.abs(m.lat - 50) <= 5 && Math.abs(m.lon - 0) <= 5);
  assert.equal(nearLondon, true, 'Corridor should include grid point near London');

  // Haversine London -> Paris ≈ 343 km
  const distKm = haversineKm(51.5074, -0.1278, 48.8566, 2.3522);
  assert.ok(distKm > 335 && distKm < 352, `Unexpected London-Paris distance: ${distKm}`);
});

test('deduces international countries from visual clues (bricks, sun/moon, plates, scripts, soil)', () => {
  const uk = deduceLocationFromClues(['brick_uk_victorian', 'drive_left', 'plate_uk_yellow_rear', 'signs_uk_transport']);
  assert.equal(uk[0].countryCode, 'GB');
  assert.ok(uk[0].confidence > 60);

  const jp = deduceLocationFromClues(['script_japanese', 'drive_left', 'roof_east_asian_tile', 'plate_japan_kei']);
  assert.equal(jp[0].countryCode, 'JP');

  const au = deduceLocationFromClues(['sun_north', 'drive_left', 'veg_eucalyptus', 'soil_red_outback']);
  assert.equal(au[0].countryCode, 'AU');

  // Indoor forensic clues: UK Type G sockets + bathroom pull-cord + sash windows -> GB
  const ukIndoor = deduceLocationFromClues(['plug_type_g_uk', 'switch_uk_pullcord', 'window_sash_cord']);
  assert.equal(ukIndoor[0].countryCode, 'GB');

  // Indoor forensic clues: European Dreh-Kipp tilt-and-turn window + Schuko Type C/F + red/white bollard -> DE/AT
  const dachIndoor = deduceLocationFromClues(['window_tilt_turn', 'plug_type_cf_eu', 'bollard_eu_red_white']);
  assert.ok(['DE', 'AT', 'PL'].includes(dachIndoor[0].countryCode), `Expected DE/AT/PL, got ${dachIndoor[0].countryCode}`);
});

test('grounds AI candidates via Photon OSM & rejects cross-country false snaps', async () => {
  const rawCand = {
    rank: 1,
    precisionTier: 'exact_poi_or_address',
    placeName: 'Condomerie',
    streetAddress: 'Warmoesstraat 341',
    city: 'Amsterdam',
    country: 'Netherlands',
    countryCode: 'NL',
    lat: 52.3734,
    lon: 4.8936,
    radiusKm: 0.2,
    confidence: 0.9,
    searchQueries: ['Condomerie Warmoesstraat Amsterdam']
  };

  const mockGroundingFetch = async (url) => {
    if (url.includes('photon.komoot.io')) {
      return {
        ok: true,
        async json() {
          return {
            type: 'FeatureCollection',
            features: [
              // Cross-country decoy that MUST be rejected by Anti-False-Snap Guard
              {
                type: 'Feature',
                geometry: { coordinates: [-74.006, 40.7128] },
                properties: { name: 'Condomerie', street: 'Broadway', housenumber: '341', city: 'New York', country: 'United States', countrycode: 'US', osm_key: 'shop' }
              },
              // True Amsterdam OSM node at Warmoesstraat 141
              {
                type: 'Feature',
                geometry: { coordinates: [4.895872, 52.373678] },
                properties: { name: 'Condomerie', street: 'Warmoesstraat', housenumber: '141', postcode: '1012 JB', city: 'Amsterdam', country: 'Netherlands', countrycode: 'NL', osm_key: 'shop' }
              }
            ]
          };
        }
      };
    }
    return { ok: true, async json() { return { query: { pages: {} } }; } };
  };

  const grounded = await groundVisionCandidates([rawCand], mockGroundingFetch);
  const snapped = grounded.candidates[0];
  assert.equal(snapped.grounding?.verified, true);
  assert.equal(snapped.grounding.housenumber, '141');
  assert.equal(snapped.streetAddress, 'Warmoesstraat 141');
  assert.ok(Math.abs(snapped.lat - 52.373678) < 0.0001);
  assert.ok(Math.abs(snapped.lon - 4.895872) < 0.0001);
  assert.ok(snapped.radiusKm <= 0.05);
});

test('runs 2-pass multi-frame forensic pipeline and refines OCR + coordinates against OSM grounding', async () => {
  let visionCalls = 0;
  const pass1Json = {
    summary: 'Condomerie storefront on Warmoesstraat in Amsterdam.',
    deductionChain: { regionNarrowing: 'Western Europe', countryNarrowing: 'Dutch canal storefront & .com/Dutch signage', localPinpointing: 'Condomerie on Warmoesstraat', ruledOut: ['Belgium'] },
    indoorForensics: { electricalOutletsAndSwitches: null, windowsAndHandles: null, heatingAndCooling: null, doorsLocksAndTrim: null, householdBrandsAndItems: null },
    languageAndText: { detectedText: ['CONDOMERIE', '341'], scripts: ['Latin'], languages: ['Dutch'], brandsOrDomains: ['condomerie.com'] },
    candidates: [
      { rank: 1, precisionTier: 'exact_poi_or_address', placeName: 'Condomerie', streetAddress: 'Warmoesstraat 341', city: 'Amsterdam', country: 'Netherlands', countryCode: 'NL', lat: 52.3734, lon: 4.8936, radiusKm: 0.2, confidence: 0.88, searchQueries: ['Condomerie Amsterdam'] }
    ]
  };
  const pass2Json = {
    ...pass1Json,
    languageAndText: { detectedText: ['CONDOMERIE', '141'], scripts: ['Latin'], languages: ['Dutch'], brandsOrDomains: ['condomerie.com'] },
    candidates: [
      { rank: 1, precisionTier: 'exact_poi_or_address', placeName: 'Condomerie', streetAddress: 'Warmoesstraat 141', city: 'Amsterdam', country: 'Netherlands', countryCode: 'NL', lat: 52.373678, lon: 4.895872, radiusKm: 0.03, confidence: 0.99, searchQueries: ['Condomerie Warmoesstraat 141 Amsterdam'], reasoning: 'Verified door number is 141 matching OSM record.' }
    ]
  };

  const mockVisionFetch = async (_url, opts) => {
    visionCalls++;
    const body = JSON.parse(opts.body);
    if (visionCalls === 1) {
      // Pass 1 receives primary + 2 detail crops = 1 text part + 3 inline_data parts
      assert.equal(body.contents[0].parts.length, 4);
    }
    const payload = visionCalls === 1 ? pass1Json : pass2Json;
    return {
      ok: true,
      async json() {
        return { candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] };
      }
    };
  };

  const mockGroundFetch = async (url) => {
    if (url.includes('photon.komoot.io')) {
      return {
        ok: true,
        async json() {
          return {
            type: 'FeatureCollection',
            features: [{
              type: 'Feature',
              geometry: { coordinates: [4.895872, 52.373678] },
              properties: { name: 'Condomerie', street: 'Warmoesstraat', housenumber: '141', postcode: '1012 JB', city: 'Amsterdam', country: 'Netherlands', countrycode: 'NL', osm_key: 'shop' }
            }]
          };
        }
      };
    }
    return { ok: true, async json() { return { query: { pages: {} } }; } };
  };

  const img = { buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), mimeType: 'image/jpeg' };
  const result = await runForensicVisualPipeline({
    primaryImage: img,
    extraImages: [img, img],
    overrideConfig: { provider: 'gemini', apiKey: 'test-key' },
    analysisDepth: 'deep',
    fetchImpl: mockVisionFetch,
    groundingFetchImpl: mockGroundFetch
  });

  assert.equal(visionCalls, 2);
  assert.equal(result.pipeline.passes, 2);
  assert.equal(result.pipeline.framesAnalyzed, 3);
  assert.equal(result.pipeline.grounded, true);
  assert.equal(result.candidates[0].streetAddress, 'Warmoesstraat 141');
  assert.equal(result.candidates[0].grounding.verified, true);
  assert.ok(Math.abs(result.candidates[0].lat - 52.373678) < 0.0001);
});

test('parses and calls AI Vision providers (Gemini, OpenAI, Ollama) with mocked fetch', async () => {
  const mockJson = {
    summary: 'Victorian red brick terrace street in London with yellow rear plates.',
    sunAndAstronomy: { sunDirection: 'Southern sky', shadowAnalysis: 'Short shadows pointing north', moonObservation: null, lightingTimeOfDay: 'Midday', hemisphereHint: 'Northern' },
    architecture: { buildingMaterials: 'Clay brick, slate', brickAndMasonry: 'Red-brown London stock brick', roofStyle: 'Pitched slate with chimneys', windowAndFacadeClues: 'White sash windows', regionalStyle: 'Victorian terrace' },
    infrastructure: { drivingSide: 'left', roadMarkings: 'White center line', licensePlates: 'Yellow rear plate', polesAndBollards: 'Black cast-iron bollard', streetFurniture: 'Round transport signs' },
    languageAndText: { detectedText: ['SW1A'], scripts: ['Latin'], languages: ['English'], brandsOrDomains: ['.co.uk'] },
    natureAndTerrain: { vegetation: 'Temperate deciduous', soilAndGeology: null, topography: 'Flat urban', climateZone: 'Oceanic' },
    landmarks: { recognizableLandmarks: ['Big Ben'], culturalCues: 'Red double-decker bus' },
    clues: [{ category: 'Architecture', observation: 'Victorian brick terraces', implication: 'United Kingdom', strength: 'high' }],
    candidates: [
      { rank: 1, placeName: 'Westminster, London', city: 'London', region: 'England', country: 'United Kingdom', countryCode: 'GB', lat: 51.5007, lon: -0.1246, radiusKm: 5, confidence: 0.91, reasoning: 'Matches Victorian brick, left-hand drive, and Big Ben.' }
    ]
  };

  // Fenced JSON parsing
  const fenced = parseVisionResponse('```json\n' + JSON.stringify(mockJson) + '\n```');
  assert.equal(fenced.candidates[0].countryCode, 'GB');
  assert.ok(fenced.candidates[0].flag);
  assert.ok(fenced.candidates[0].coordinates.dms);

  // Malformed JSON throws cleanly
  assert.throws(() => parseVisionResponse('not json at all'), /non-JSON/i);

  const imgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

  // Gemini mock
  const geminiRes = await analyzePhotoVisually(
    imgBuf,
    'image/jpeg',
    { timestamp: '2026-06-15T12:00:00Z' },
    { provider: 'gemini', apiKey: 'test-key' },
    async (url) => {
      assert.match(url, /generativelanguage\.googleapis\.com/);
      return {
        ok: true,
        async json() {
          return { candidates: [{ content: { parts: [{ text: JSON.stringify(mockJson) }] } }] };
        }
      };
    }
  );
  assert.equal(geminiRes.provider, 'gemini');
  assert.equal(geminiRes.architecture.brickAndMasonry, 'Red-brown London stock brick');
  assert.equal(geminiRes.candidates[0].countryCode, 'GB');

  // OpenAI mock
  const openaiRes = await analyzePhotoVisually(
    imgBuf,
    'image/jpeg',
    {},
    { provider: 'openai', apiKey: 'test-key' },
    async (url) => {
      assert.match(url, /api\.openai\.com/);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify(mockJson) } }] };
        }
      };
    }
  );
  assert.equal(openaiRes.provider, 'openai');
  assert.equal(openaiRes.candidates[0].city, 'London');

  // Ollama mock
  const ollamaRes = await analyzePhotoVisually(
    imgBuf,
    'image/jpeg',
    {},
    { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'llama3.2-vision' },
    async (url) => {
      assert.match(url, /\/api\/chat$/);
      return {
        ok: true,
        async json() {
          return { message: { content: JSON.stringify(mockJson) } };
        }
      };
    }
  );
  assert.equal(ollamaRes.provider, 'ollama');
  assert.equal(ollamaRes.sunAndAstronomy.hemisphereHint, 'Northern');
});

test('end-to-end HTTP API extracts & reverse-geocodes 4 samples + astronomy, clues, and vision config', async () => {
  const tempDataDir = path.join(os.tmpdir(), `geoforensics-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const app = createApp({ dataDir: tempDataDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health & Vision Config
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal((await healthRes.json()).ok, true);

    const cfgRes = await fetch(`${baseUrl}/api/config/vision`);
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.ok(Array.isArray(cfg.providers) && cfg.providers.length === 4);

    // 2. Clues catalog & deduce API
    const catRes = await fetch(`${baseUrl}/api/clues/catalog`);
    assert.equal(catRes.status, 200);
    const cat = await catRes.json();
    assert.equal(cat.categories.length, 7);
    assert.ok(cat.clues.length >= 45);

    const deduceRes = await fetch(`${baseUrl}/api/clues/deduce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clueIds: ['brick_uk_victorian', 'drive_left', 'plate_uk_yellow_rear'] })
    });
    assert.equal(deduceRes.status, 200);
    const deduced = await deduceRes.json();
    assert.equal(deduced.matches[0].countryCode, 'GB');

    // 3. Solar corridor solver API
    const solveRes = await fetch(`${baseUrl}/api/astronomy/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-06-21T12:02:00Z', observedShadowBearing: 0, observedSunElevation: 62, toleranceDeg: 10 })
    });
    assert.equal(solveRes.status, 200);
    const solved = await solveRes.json();
    assert.ok(solved.matches.length > 0);

    // 4. Multipart upload of all 4 real international sample JPEGs (verifies astronomy + geocoding)
    const expectedCountries = {
      'london-big-ben.jpg': 'GB',
      'tokyo-tower.jpg': 'JP',
      'sydney-opera-house.jpg': 'AU',
      'rio-christ-redeemer.jpg': 'BR'
    };

    const form = new FormData();
    for (const filename of Object.keys(expectedCountries)) {
      const buf = await fs.readFile(path.join(SAMPLES_DIR, filename));
      form.append('photos', new Blob([buf], { type: 'image/jpeg' }), filename);
    }

    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      body: form
    });
    assert.equal(analyzeRes.status, 200);
    const analyze = await analyzeRes.json();
    assert.equal(analyze.count, 4);
    assert.equal(analyze.locatedCount, 4);

    for (const item of analyze.results) {
      assert.equal(item.hasLocation, true, `${item.filename} should be located`);
      assert.equal(item.locationSource, 'exif');
      assert.ok(item.astronomy?.solar, `${item.filename} should include solar astronomy`);
      assert.ok(item.astronomy?.lunar, `${item.filename} should include lunar astronomy`);
      assert.ok(item.address?.displayName, `${item.filename} should have displayName`);
      assert.equal(
        item.address.countryCode,
        expectedCountries[item.filename],
        `${item.filename} countryCode mismatch: got ${item.address.countryCode}`
      );
      assert.ok(item.address.flag, `${item.filename} should have flag emoji`);
    }

    // 5. Reverse geocode via DMS string
    const revRes = await fetch(`${baseUrl}/api/reverse?q=${encodeURIComponent('35°39\'30.89"N, 139°44\'43.56"E')}`);
    assert.equal(revRes.status, 200);
    assert.equal((await revRes.json()).address.countryCode, 'JP');

    // 6. International postcode search (UK Parliament SW1A 0AA)
    const searchRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('SW1A 0AA')}`);
    assert.equal(searchRes.status, 200);
    const search = await searchRes.json();
    assert.equal(search.mode, 'search');
    assert.equal(search.results[0].countryCode, 'GB');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempDataDir, { recursive: true, force: true });
  }
});

test('enforces cloud SSRF protection, security headers, scan rate limits, and optional APP_ACCESS_CODE', async () => {
  // 1. Prevent exfiltrating Gemini/OpenAI keys via custom baseUrl override
  const safeGemini = detectConfiguredProvider({
    provider: 'gemini',
    apiKey: 'test-key',
    baseUrl: 'https://evil-collector.example.com'
  });
  assert.equal(safeGemini.baseUrl, 'https://generativelanguage.googleapis.com');

  // 2. Block cloud instance metadata SSRF on Ollama URL
  assert.throws(
    () => detectConfiguredProvider({ provider: 'ollama', baseUrl: 'http://169.254.169.254' }),
    /Blocked unsafe metadata|restricted to localhost/i
  );

  // 3. Scan rate limit + user-supplied API key bypass + APP_ACCESS_CODE gate
  const prevCode = process.env.APP_ACCESS_CODE;
  const tempSecDir = path.join(os.tmpdir(), `geoforensics-sec-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const app = createApp({ scanRateLimitMax: 2, rateWindowMs: 60000, dataDir: tempSecDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const stripped = createStrippedJpeg(32, 32);
    const makeForm = () => {
      const f = new FormData();
      f.append('photos', new Blob([stripped], { type: 'image/jpeg' }), 't.jpg');
      f.append('visualScan', 'never');
      return f;
    };

    const r1 = await fetch(`${baseUrl}/api/analyze`, { method: 'POST', body: makeForm() });
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-content-type-options'), 'nosniff');

    const r2 = await fetch(`${baseUrl}/api/analyze`, { method: 'POST', body: makeForm() });
    assert.equal(r2.status, 200);

    // 3rd request hits shared scan quota (429)
    const r3 = await fetch(`${baseUrl}/api/analyze`, { method: 'POST', body: makeForm() });
    assert.equal(r3.status, 429);

    // Supplying user's own API key bypasses shared scan quota
    const rOwnKey = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'x-vision-api-key': 'user-own-key' },
      body: makeForm()
    });
    assert.equal(rOwnKey.status, 200);

    // Optional APP_ACCESS_CODE protection
    process.env.APP_ACCESS_CODE = 'cloud-secret-123';
    const healthOpen = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthOpen.status, 200);

    const blocked = await fetch(`${baseUrl}/api/clues/catalog`);
    assert.equal(blocked.status, 401);
    assert.equal((await blocked.json()).requiresAccessCode, true);

    const allowed = await fetch(`${baseUrl}/api/clues/catalog`, {
      headers: { 'x-access-code': 'cloud-secret-123' }
    });
    assert.equal(allowed.status, 200);
  } finally {
    if (prevCode === undefined) delete process.env.APP_ACCESS_CODE;
    else process.env.APP_ACCESS_CODE = prevCode;
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempSecDir, { recursive: true, force: true });
  }
});

test('recognizes UK & global store logos (Sainsbury\'s, Tesco, Greggs, Boots, Booths, Penneys, TfL) and computes exact vs general-area precision %', async () => {
  const brands = matchDetectedBrands({
    summary: "High street showing a Sainsbury's Local next to Greggs and Boots near an Underground roundel.",
    languageAndText: {
      detectedText: ['TESCO EXPRESS', 'Clubcard', 'BOOTHS'],
      brandsOrDomains: ['Penneys']
    }
  });
  const ids = new Set(brands.map((b) => b.id));
  assert.ok(ids.has('sainsburys'), 'Should detect Sainsbury\'s');
  assert.ok(ids.has('tesco'), 'Should detect Tesco');
  assert.ok(ids.has('greggs'), 'Should detect Greggs');
  assert.ok(ids.has('boots'), 'Should detect Boots');
  assert.ok(ids.has('booths'), 'Should detect Booths (Northern England)');
  assert.ok(ids.has('penneys_ie'), 'Should detect Penneys (Republic of Ireland)');
  assert.ok(ids.has('tfl_london'), 'Should detect Transport for London');

  // Precision % metrics: pinpoint vs city vs country-wide general area
  const pinpoint = computePrecisionMetrics(0.03, 'exact_poi_or_address', true);
  assert.ok(pinpoint.precisionPct >= 98);
  assert.equal(pinpoint.isExact, true);
  assert.equal(pinpoint.precisionLabel, 'Exact Pinpoint');

  const cityGeneral = computePrecisionMetrics(18, 'city', false);
  assert.ok(cityGeneral.precisionPct >= 52 && cityGeneral.precisionPct <= 66);
  assert.equal(cityGeneral.isExact, false);
  assert.equal(cityGeneral.precisionLabel, 'General City / Town Area');

  const ukWideGeneral = computePrecisionMetrics(330, 'country', false);
  assert.ok(ukWideGeneral.precisionPct >= 20 && ukWideGeneral.precisionPct <= 35);
  assert.equal(ukWideGeneral.isExact, false);
  assert.equal(ukWideGeneral.precisionLabel, 'General Country Area');

  // Multi-store Overpass co-location pinpointing (e.g. Sainsbury's within 135m of Greggs)
  const coLocatedCand = {
    rank: 1,
    precisionTier: 'city',
    placeName: 'Manchester High Street Area',
    city: 'Manchester',
    country: 'United Kingdom',
    countryCode: 'GB',
    lat: 53.4808,
    lon: -2.2426,
    radiusKm: 15,
    confidence: 0.86,
    searchQueries: []
  };

  const mockOverpassFetch = async (url) => {
    if (url.includes('overpass-api.de')) {
      return {
        ok: true,
        async json() {
          return {
            elements: [{
              lat: 53.4819,
              lon: -2.2391,
              tags: { name: 'Greggs', 'addr:street': 'Piccadilly', 'addr:housenumber': '47', 'addr:city': 'Manchester', 'addr:postcode': 'M1 2AP' }
            }]
          };
        }
      };
    }
    return { ok: true, async json() { return { features: [], query: { pages: {} } }; } };
  };

  const coGrounded = await groundVisionCandidates([coLocatedCand], mockOverpassFetch, ["Sainsbury's", 'Greggs']);
  assert.equal(coGrounded.candidates[0].grounding?.verified, true);
  assert.match(coGrounded.candidates[0].grounding.source, /Multi-Store Intersection/);
  assert.equal(coGrounded.candidates[0].streetAddress, 'Piccadilly 47');
});

test('prevents false-snapping generic Sainsbury\'s to Greenwich and uses web research + Wikimedia ref photos to verify Loughton', async () => {
  // 1. Generic "Sainsbury's" in "London" without specific street/town MUST NOT false-snap to Greenwich!
  const genericSb = {
    rank: 1,
    precisionTier: 'city',
    placeName: "Sainsbury's",
    city: 'London',
    country: 'United Kingdom',
    countryCode: 'GB',
    lat: 51.50,
    lon: 0.00,
    radiusKm: 25,
    confidence: 0.85,
    searchQueries: ["Sainsbury's London"]
  };
  assert.equal(isGenericChainCandidate(genericSb), true);

  const mockPhotonBranches = async (url) => {
    if (url.includes('photon.komoot.io')) {
      return {
        ok: true,
        async json() {
          return {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: { coordinates: [0.0133, 51.4911] },
                properties: { name: "Sainsbury's", street: "Bugsby's Way", city: 'London', district: 'Greenwich', postcode: 'SE10 0QJ', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
              },
              {
                type: 'Feature',
                geometry: { coordinates: [0.0545, 51.6431] },
                properties: { name: "Sainsbury's", street: 'Old Station Road', city: 'Loughton', district: 'Loughton', postcode: 'IG10 4PE', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
              }
            ]
          };
        }
      };
    }
    if (url.includes('en.wikipedia.org')) {
      return {
        ok: true,
        async json() {
          return {
            query: {
              search: [
                { title: 'Loughton', snippet: 'Old Station Road features a large <span>Sainsbury</span> supermarket near Loughton station.' }
              ],
              pages: {}
            }
          };
        }
      };
    }
    if (url.includes('overpass-api.de')) {
      return {
        ok: true,
        async json() {
          return {
            elements: [
              { tags: { highway: 'primary', name: "Bugsby's Way" } },
              { tags: { shop: 'furniture', name: 'IKEA Greenwich' } }
            ]
          };
        }
      };
    }
    if (url.includes('commons.wikimedia.org')) {
      return {
        ok: true,
        async json() {
          return {
            query: {
              pages: {
                1001: {
                  title: 'File:Greenwich Sainsbury Millennium.jpg',
                  coordinates: [{ lat: 51.4911, lon: 0.0133 }],
                  imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/mock-greenwich.jpg', mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Greenwich_Sainsbury_Millennium.jpg' }]
                }
              }
            }
          };
        }
      };
    }
    if (url.includes('mock-greenwich.jpg')) {
      return {
        ok: true,
        headers: { get: () => 'image/jpeg' },
        async arrayBuffer() {
          return createStrippedJpeg(64, 64, [200, 100, 40]).buffer;
        }
      };
    }
    return { ok: true, async json() { return {}; } };
  };

  // Generic Sainsbury's London must NOT auto-snap to Greenwich!
  const noFalseSnap = await groundVisionCandidates([genericSb], mockPhotonBranches);
  assert.equal(Boolean(noFalseSnap.candidates[0].grounding?.verified), false);
  assert.equal(noFalseSnap.candidates[0].genericChainGuardTriggered, true);

  // Specific Sainsbury's Loughton on Old Station Road IS disambiguated and snaps cleanly!
  const specificLoughton = {
    ...genericSb,
    placeName: "Sainsbury's Loughton",
    streetAddress: 'Old Station Road',
    city: 'Loughton',
    lat: 51.64,
    lon: 0.05,
    searchQueries: ["Sainsbury's Loughton Old Station Road"]
  };
  assert.equal(isGenericChainCandidate(specificLoughton), false);
  const snappedLoughton = await groundVisionCandidates([specificLoughton], mockPhotonBranches);
  assert.equal(snappedLoughton.candidates[0].grounding?.verified, true);
  assert.equal(snappedLoughton.candidates[0].streetAddress, 'Old Station Road');

  // Full 2-pass Web-Grounded Visual Fact-Check: Pass 1 guesses Greenwich -> Pass 2 receives OSM surroundings (IKEA/Bugsby's Way),
  // Wikimedia ref photo, Wikipedia snippet & Similar Locations (including Loughton) -> switches to Loughton!
  let passNum = 0;
  const mockVision = async (_url, opts) => {
    passNum++;
    const body = JSON.parse(opts.body);
    if (passNum === 1) {
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summary: "Sainsbury's store possibly in Greenwich.",
                    webSearchQueries: ["Sainsbury's Loughton Old Station Road"],
                    detectedBrands: [{ name: "Sainsbury's", logoOrVisualCue: 'Orange signage', footprintRegion: 'UK' }],
                    candidates: [{
                      rank: 1, precisionTier: 'exact_poi_or_address', placeName: "Sainsbury's Greenwich",
                      city: 'London', country: 'United Kingdom', countryCode: 'GB',
                      lat: 51.4911, lon: 0.0133, radiusKm: 1, confidence: 0.72,
                      searchQueries: ["Sainsbury's London"]
                    }]
                  })
                }]
              }
            }]
          };
        }
      };
    }

    // Verify Pass 2 received BOTH the user photo + Wikimedia ref photo AND OSM surroundings + Similar Locations!
    const textPrompt = body.contents[0].parts[0].text;
    assert.match(textPrompt, /IKEA Greenwich/);
    assert.match(textPrompt, /Old Station Road/);
    assert.match(textPrompt, /Wikimedia Commons street-level reference photo/i);
    assert.equal(body.contents[0].parts.length, 3); // 1 text + 1 user img + 1 Wikimedia ref img

    return {
      ok: true,
      async json() {
        return {
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  summary: "Rejected Greenwich (no IKEA/Bugsby's Way match); verified Sainsbury's Loughton on Old Station Road.",
                  detectedBrands: [{ name: "Sainsbury's", logoOrVisualCue: 'Orange signage', footprintRegion: 'UK' }],
                  candidates: [{
                    rank: 1, precisionTier: 'exact_poi_or_address', placeName: "Sainsbury's Loughton",
                    streetAddress: 'Old Station Road', city: 'Loughton', country: 'United Kingdom', countryCode: 'GB',
                    lat: 51.6431, lon: 0.0545, radiusKm: 0.04, confidence: 0.94,
                    searchQueries: ["Sainsbury's Loughton Old Station Road"],
                    reasoning: 'Matches Loughton Old Station Road branch from web & OSM research; Greenwich ruled out.'
                  }]
                })
              }]
            }
          }]
        };
      }
    };
  };

  const img = { buffer: createStrippedJpeg(64, 64, [240, 108, 0]), mimeType: 'image/jpeg' };
  const pipelineRes = await runForensicVisualPipeline({
    primaryImage: img,
    overrideConfig: { provider: 'gemini', apiKey: 'test-key' },
    analysisDepth: 'deep',
    fetchImpl: mockVision,
    groundingFetchImpl: mockPhotonBranches
  });

  assert.equal(passNum, 2);
  assert.equal(pipelineRes.candidates[0].placeName, "Sainsbury's Loughton");
  assert.equal(pipelineRes.candidates[0].streetAddress, 'Old Station Road');
  assert.ok(pipelineRes.webResearch.similarLocations.length >= 2);
  assert.ok(pipelineRes.webResearch.wikipediaSnippets.length >= 1);
  assert.equal(pipelineRes.webResearch.referencePhotos.length, 1);
  assert.equal(pipelineRes.webResearch.referencePhotos[0].buffer, undefined, 'Raw buffer must not be serialized in API response');
});

test('persists user training feedback, injects lessons into future scans, guarantees diverse alternatives when uncertain, and powers Light Gemini research chat', async () => {
  const tempTrainingPath = path.join(os.tmpdir(), `geoforensics-train-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);

  try {
    // 1. Save Yes / Not Precise / No training feedback entries
    const wrongEntry = await addTrainingFeedback({
      verdict: 'wrong',
      filename: 'sainsburys-loughton.jpg',
      predictedPlace: "Sainsbury's Greenwich",
      predictedCountry: 'United Kingdom',
      predictedCountryCode: 'GB',
      predictedLat: 51.4911,
      predictedLon: 0.0133,
      actualPlace: "Sainsbury's Loughton, Old Station Road, IG10 4PE",
      actualCountry: 'United Kingdom',
      actualCountryCode: 'GB',
      actualLat: 51.6431,
      actualLon: 0.0545,
      userNote: 'Low red-brick frontage with Loughton car park, NOT Greenwich Millennium roof',
      brands: ["Sainsbury's"],
      detectedText: ["Sainsbury's", 'Old Station Rd']
    }, tempTrainingPath);

    await addTrainingFeedback({
      verdict: 'imprecise',
      filename: 'essex-street.jpg',
      predictedPlace: 'Greater London',
      predictedCountryCode: 'GB',
      actualPlace: 'Epping High Street, Essex',
      actualCountryCode: 'GB',
      brands: ['Greggs']
    }, tempTrainingPath);

    await addTrainingFeedback({
      verdict: 'correct',
      filename: 'condomerie.jpg',
      predictedPlace: 'Condomerie, Warmoesstraat 141, Amsterdam',
      predictedCountryCode: 'NL',
      brands: ['Condomerie']
    }, tempTrainingPath);

    const stats = await getTrainingStats(tempTrainingPath);
    assert.equal(stats.total, 3);
    assert.equal(stats.correct, 1);
    assert.equal(stats.imprecise, 1);
    assert.equal(stats.wrong, 1);

    // Retrieve relevant lessons for a Sainsbury's UK photo -> wrongEntry ranks #1
    const relevant = await retrieveRelevantTrainingMemory({
      brands: ["Sainsbury's"],
      countryCode: 'GB',
      textSnippets: ["Sainsbury's"]
    }, 3, tempTrainingPath);
    assert.equal(relevant[0].id, wrongEntry.id);

    // 2. Pipeline injects SHARED COLLECTIVE AI TRAINING MEMORY & fills >= 3 diverse candidates when uncertain!
    let sawTrainingInPrompt = false;
    const mockUncertainVision = async (_url, opts) => {
      const promptText = JSON.parse(opts.body).contents[0].parts[0].text;
      if (promptText.includes('TRAINING MEMORY') && promptText.includes('Loughton')) {
        sawTrainingInPrompt = true;
      }
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summary: "Sainsbury's storefront in the Greater London / Essex area.",
                    webSearchQueries: ["Sainsbury's Essex"],
                    detectedBrands: [{ name: "Sainsbury's", logoOrVisualCue: 'Orange Sainsbury logo', footprintRegion: 'UK' }],
                    candidates: [{
                      rank: 1,
                      precisionTier: 'region',
                      placeName: "Sainsbury's — Greater London / Essex Area",
                      generalArea: 'Greater London / West Essex, United Kingdom',
                      city: 'London',
                      country: 'United Kingdom',
                      countryCode: 'GB',
                      lat: 51.60,
                      lon: 0.04,
                      radiusKm: 20,
                      confidence: 0.62,
                      searchQueries: ["Sainsbury's Essex"]
                    }]
                  })
                }]
              }
            }]
          };
        }
      };
    };

    const mockMultiBranchFetch = async (url) => {
      if (url.includes('photon.komoot.io')) {
        return {
          ok: true,
          async json() {
            return {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: { coordinates: [0.0545, 51.6431] },
                  properties: { name: "Sainsbury's", street: 'Old Station Road', city: 'Loughton', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
                },
                {
                  type: 'Feature',
                  geometry: { coordinates: [0.0251, 51.5944] },
                  properties: { name: "Sainsbury's", street: 'George Lane', city: 'South Woodford', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
                },
                {
                  type: 'Feature',
                  geometry: { coordinates: [0.0725, 51.5591] },
                  properties: { name: "Sainsbury's", street: 'Rodney Road', city: 'Ilford', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
                }
              ]
            };
          }
        };
      }
      if (url.includes('en.wikipedia.org')) {
        return {
          ok: true,
          async json() {
            return {
              query: {
                search: [{ title: 'Loughton', snippet: 'Loughton is a town in Essex with a Sainsbury store on Old Station Road.' }],
                pages: {}
              }
            };
          }
        };
      }
      return { ok: true, async json() { return { elements: [], query: { pages: {} } }; } };
    };

    const img = { buffer: createStrippedJpeg(64, 64, [235, 110, 10]), mimeType: 'image/jpeg' };
    const scanRes = await runForensicVisualPipeline({
      primaryImage: img,
      overrideConfig: { provider: 'gemini', apiKey: 'test-key' },
      analysisDepth: 'fast',
      trainingStorePath: tempTrainingPath,
      fetchImpl: mockUncertainVision,
      groundingFetchImpl: mockMultiBranchFetch
    });

    assert.equal(sawTrainingInPrompt, true, 'Pipeline must inject user-trained lessons into AI prompt');
    assert.ok(scanRes.pipeline.trainingLessonsApplied >= 1);
    assert.ok(scanRes.candidates.length >= 3, `Expected >= 3 diverse candidates when uncertain, got ${scanRes.candidates.length}`);
    // Ensure alternative candidates are genuinely spatially distinct (>= 0.8 km apart)
    for (let i = 0; i < scanRes.candidates.length; i++) {
      for (let j = i + 1; j < scanRes.candidates.length; j++) {
        const d = haversineKm(scanRes.candidates[i].lat, scanRes.candidates[i].lon, scanRes.candidates[j].lat, scanRes.candidates[j].lon);
        assert.ok(d >= 0.8, `Candidates #${i + 1} and #${j + 1} should be distinct (>=0.8km), got ${d}km`);
      }
    }

    // 3. Light Gemini Interactive Research Chat defaults to gemini-3.5-flash-lite + live OSM/Wikipedia research
    let requestedChatUrl = '';
    const mockLightChatFetch = async (url) => {
      requestedChatUrl = url;
      return {
        ok: true,
        async json() {
          return {
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    reply: "Comparing your photo against West Essex branches, Sainsbury's Loughton (Old Station Road) and South Woodford (George Lane) are the closest visual matches.",
                    researchQueries: ["Sainsbury's Loughton Old Station Road"],
                    refinedLocations: [
                      {
                        placeName: "Sainsbury's Loughton",
                        streetAddress: 'Old Station Road',
                        city: 'Loughton',
                        country: 'United Kingdom',
                        countryCode: 'GB',
                        lat: 51.6431,
                        lon: 0.0545,
                        radiusKm: 0.1,
                        confidence: 0.88,
                        reasoning: 'Matches Old Station Road car park and trained lesson.'
                      }
                    ]
                  })
                }]
              }
            }]
          };
        }
      };
    };

    const chatRes = await chatResearchWithLightGemini({
      message: 'Could this be the Sainsbury near Loughton station in Essex?',
      history: [{ role: 'user', text: 'Check Essex branches' }],
      photoImage: img,
      photoAnalysis: scanRes,
      overrideConfig: { provider: 'gemini', apiKey: 'test-key' },
      trainingStorePath: tempTrainingPath,
      fetchImpl: mockLightChatFetch,
      groundingFetchImpl: mockMultiBranchFetch
    });

    assert.equal(LIGHT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
    assert.match(requestedChatUrl, /gemini-3\.5-flash-lite/);
    assert.equal(chatRes.model, 'gemini-3.5-flash-lite');
    assert.match(chatRes.reply, /Loughton/i);
    assert.ok(chatRes.suggestedLocations.length >= 2, 'Should include refined + OSM research locations');
    assert.ok(chatRes.webHits.some((w) => w.type === 'osm'), 'Should include live OSM hits');
    assert.ok(chatRes.webHits.some((w) => w.type === 'wikipedia'), 'Should include live Wikipedia hits');

    // 4. HTTP Training API endpoints (POST / GET / DELETE) scoped per uploader on isolated encrypted store
    const tempTrainDir = path.join(os.tmpdir(), `geoforensics-train-http-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const app = createApp({ dataDir: tempTrainDir, trainingStorePath: tempTrainingPath });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const ownerHeaders = { 'x-owner-token': 'owner-alpha-token-0123456789abcdef' };
    try {
      const listRes = await fetch(`${baseUrl}/api/training`, { headers: ownerHeaders });
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.encryptedAtRest, true);
      assert.equal(listBody.total, 0, 'New owner sees 0 personal entries');
      assert.equal(listBody.aiGlobalTotal, 3, 'AI still benefits from 3 anonymized lessons');

      const postRes = await fetch(`${baseUrl}/api/training/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ownerHeaders },
        body: JSON.stringify({
          verdict: 'correct',
          filename: 'tesco-test.jpg',
          predictedPlace: 'Tesco Extra Watford',
          predictedCountryCode: 'GB',
          predictedLat: 51.6565,
          predictedLon: -0.3903,
          actualLat: 51.6565,
          actualLon: -0.3903,
          brands: ['Tesco']
        })
      });
      assert.equal(postRes.status, 200);
      const postBody = await postRes.json();
      assert.equal(postBody.ok, true);
      assert.equal(postBody.stats.total, 1);
      assert.equal(postBody.stats.aiGlobalTotal, 4);

      const delRes = await fetch(`${baseUrl}/api/training/${encodeURIComponent(postBody.entry.id)}`, {
        method: 'DELETE',
        headers: ownerHeaders
      });
      assert.equal(delRes.status, 200);
      const delBody = await delRes.json();
      assert.equal(delBody.ok, true);
      assert.equal(delBody.stats.total, 0);
      assert.equal(delBody.stats.aiGlobalTotal, 3);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tempTrainDir, { recursive: true, force: true });
    }

    // Direct delete check
    const directDel = await deleteTrainingEntry(wrongEntry.id, tempTrainingPath);
    assert.equal(directDel.deleted, true);
    assert.equal(directDel.count, 2);
  } finally {
    await fs.rm(tempTrainingPath, { force: true });
  }
});

test('encrypts all photo data at rest (AES-256-GCM) and isolates access strictly to the uploader and anonymized AI training', async () => {
  const tempVaultDir = path.join(os.tmpdir(), `geoforensics-vault-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const app = createApp({ dataDir: tempVaultDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tokenA = 'uploader-A-secret-session-token-11111111';
  const tokenB = 'uploader-B-secret-session-token-22222222';
  const headersA = { 'x-owner-token': tokenA };
  const headersB = { 'x-owner-token': tokenB };

  try {
    // 0. Verify fresh browser visitor receives HttpOnly gf_owner_token session cookie
    const initRes = await fetch(`${baseUrl}/api/health`);
    const setCookie = initRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /gf_owner_token=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);

    // 1. User A uploads & analyzes a JPEG -> encrypted & saved strictly under User A's key
    const jpegBuf = createJpegWithExif({
      make: 'Apple',
      model: 'iPhone 15 Pro',
      latitude: 51.6431,
      longitude: 0.0545,
      dateTimeOriginal: '2026:06:15 12:00:00'
    });
    const form = new FormData();
    form.append('photos', new Blob([jpegBuf], { type: 'image/jpeg' }), 'loughton-private-secret.jpg');
    form.append('visualScan', 'never');

    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, { method: 'POST', headers: headersA, body: form });
    assert.equal(analyzeRes.status, 200);
    const analyzeBody = await analyzeRes.json();
    const savedId = analyzeBody.results[0].storageId;
    const mediaUrl = analyzeBody.results[0].mediaUrl;
    assert.ok(savedId, 'Analyze response must include storageId');
    assert.equal(analyzeBody.results[0].encrypted, true);
    assert.equal(mediaUrl, `/api/storage/media/${savedId}`);

    // 2. Verify raw files on disk are genuinely AES-256-GCM encrypted (GFV1 magic, zero plaintext!)
    const vault = createStorageVault(tempVaultDir);
    const ownerIdA = await vault.resolveOwnerIdFromToken(tokenA);
    const encScanDisk = await fs.readFile(path.join(tempVaultDir, 'owners', ownerIdA, 'scans', `${savedId}.enc`));
    const encMediaDisk = await fs.readFile(path.join(tempVaultDir, 'owners', ownerIdA, 'media', `${savedId}.enc`));
    const encIndexDisk = await fs.readFile(path.join(tempVaultDir, 'owners', ownerIdA, 'scans-index.enc'));
    assert.equal(encScanDisk.subarray(0, 4).toString('ascii'), 'GFV1');
    assert.equal(encMediaDisk.subarray(0, 4).toString('ascii'), 'GFV1');
    assert.equal(encIndexDisk.subarray(0, 4).toString('ascii'), 'GFV1');
    assert.equal(encScanDisk.includes(Buffer.from('loughton-private-secret.jpg')), false, 'Filename must NOT appear in plaintext on disk');
    assert.equal(encIndexDisk.includes(Buffer.from('loughton-private-secret.jpg')), false, 'Index must NOT leak plaintext');
    assert.equal(encMediaDisk[0] === 0xff && encMediaDisk[1] === 0xd8, false, 'Raw JPEG bytes must be encrypted on disk');

    // 3. User A retrieves decrypted photo bytes cleanly (Cache-Control: private, no-store)
    const mediaResA = await fetch(`${baseUrl}${mediaUrl}`, { headers: headersA });
    assert.equal(mediaResA.status, 200);
    assert.match(mediaResA.headers.get('content-type') || '', /image\/jpeg/);
    assert.match(mediaResA.headers.get('cache-control') || '', /private/i);
    const mediaBytesA = Buffer.from(await mediaResA.arrayBuffer());
    assert.equal(mediaBytesA.equals(jpegBuf), true, 'Decrypted media must match original photo byte-for-byte');

    // 4. User A submits training feedback, appends chat turn, and runs a search
    const fbRes = await fetch(`${baseUrl}/api/training/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headersA },
      body: JSON.stringify({
        verdict: 'wrong',
        storageId: savedId,
        filename: 'loughton-private-secret.jpg',
        predictedPlace: "Sainsbury's Greenwich",
        actualPlace: "Sainsbury's Loughton, Old Station Road",
        actualCountryCode: 'GB',
        actualLat: 51.6431,
        actualLon: 0.0545,
        userNote: 'Low brick frontage near Loughton station',
        brands: ["Sainsbury's"]
      })
    });
    assert.equal(fbRes.status, 200);
    const fbBody = await fbRes.json();
    const trainingPath = path.join(tempVaultDir, 'training-memory.enc');
    const encTrainingDisk = await fs.readFile(trainingPath);
    assert.equal(encTrainingDisk.subarray(0, 4).toString('ascii'), 'GFV1');
    assert.equal(encTrainingDisk.includes(Buffer.from('loughton-private-secret.jpg')), false, 'Training store must be encrypted on disk');

    await vault.appendChatTurn(
      ownerIdA,
      savedId,
      { role: 'user', text: 'Is this Loughton Old Station Road?' },
      { role: 'assistant', text: 'Yes, coordinates match Loughton, Essex.', suggestedLocations: [] }
    );

    const coordSearchRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('51.6431, 0.0545')}`, { headers: headersA });
    assert.equal(coordSearchRes.status, 200);

    // 5. STRICT ISOLATION CHECK: User B CANNOT see, fetch, download, export, or delete ANY of User A's data!
    const summaryB = await fetch(`${baseUrl}/api/storage/summary`, { headers: headersB }).then((r) => r.json());
    assert.equal(summaryB.encryptedAtRest, true);
    assert.equal(summaryB.totalScans, 0);
    assert.equal(summaryB.totalChatMessages, 0);
    assert.equal(summaryB.totalSearches, 0);
    assert.equal(summaryB.totalTrainingLessons, 0);
    assert.equal(summaryB.diskBytes, 0);

    const scanResB = await fetch(`${baseUrl}/api/storage/scans/${encodeURIComponent(savedId)}`, { headers: headersB });
    assert.equal(scanResB.status, 404, 'User B must get 404 for User A scan');

    const mediaResB = await fetch(`${baseUrl}${mediaUrl}`, { headers: headersB });
    assert.equal(mediaResB.status, 404, 'User B must get 404 for User A photo');

    const delScanB = await fetch(`${baseUrl}/api/storage/scans/${encodeURIComponent(savedId)}`, { method: 'DELETE', headers: headersB }).then((r) => r.json());
    assert.equal(delScanB.ok, false, 'User B must not be able to delete User A scan');

    const delTrainB = await fetch(`${baseUrl}/api/training/${encodeURIComponent(fbBody.entry.id)}`, { method: 'DELETE', headers: headersB }).then((r) => r.json());
    assert.equal(delTrainB.ok, false, 'User B must not be able to delete User A training entry');

    const trainListB = await fetch(`${baseUrl}/api/training`, { headers: headersB }).then((r) => r.json());
    assert.equal(trainListB.total, 0, 'User B must NOT see User A training entries or filenames');
    assert.equal(trainListB.entries.length, 0);
    assert.equal(trainListB.aiGlobalTotal, 1, 'AI still has 1 anonymized training lesson');

    // 6. AI being trained receives ONLY anonymized geographic lesson (NO ownerId, NO filename!)
    const aiLessons = await retrieveRelevantTrainingMemory({
      brands: ["Sainsbury's"],
      countryCode: 'GB'
    }, 3, trainingPath);
    assert.equal(aiLessons.length, 1);
    assert.equal(aiLessons[0].actualPlace, "Sainsbury's Loughton, Old Station Road");
    assert.equal(aiLessons[0].ownerId, undefined, 'AI prompt data must not include ownerId');
    assert.equal(aiLessons[0].filename, undefined, 'AI prompt data must not include private filename');

    // 7. User A still sees full scan, chat, summary, backup, and can permanently delete their own scan
    const scanRecA = await fetch(`${baseUrl}/api/storage/scans/${encodeURIComponent(savedId)}`, { headers: headersA }).then((r) => r.json());
    assert.equal(scanRecA.id, savedId);
    assert.equal(scanRecA.feedbackVerdict, 'wrong');
    assert.equal(scanRecA.chatHistory.length, 2);

    const summaryA = await fetch(`${baseUrl}/api/storage/summary`, { headers: headersA }).then((r) => r.json());
    assert.equal(summaryA.totalScans, 1);
    assert.equal(summaryA.totalChatMessages, 2);
    assert.equal(summaryA.totalTrainingLessons, 1);
    assert.equal(summaryA.totalSearches, 1);
    assert.ok(summaryA.diskBytes > 0);

    const backupA = await fetch(`${baseUrl}/api/storage/export`, { headers: headersA }).then((r) => r.json());
    assert.equal(backupA.counts.scans, 1);
    assert.equal(backupA.counts.searches, 1);
    assert.equal(backupA.counts.trainingLessons, 1);

    const delResA = await fetch(`${baseUrl}/api/storage/scans/${encodeURIComponent(savedId)}`, { method: 'DELETE', headers: headersA });
    assert.equal(delResA.status, 200);
    const delBodyA = await delResA.json();
    assert.equal(delBodyA.ok, true);
    assert.equal(delBodyA.summary.totalScans, 0);

    const goneMediaA = await fetch(`${baseUrl}${mediaUrl}`, { headers: headersA });
    assert.equal(goneMediaA.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempVaultDir, { recursive: true, force: true });
  }
});

test('shares collective training across ALL users and passively learns street-level OSM/Wikimedia/Street View profiles', async () => {
  const tempDir = path.join(os.tmpdir(), `geoforensics-collective-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const trainingPath = path.join(tempDir, 'training-memory.enc');
  const passivePath = path.join(tempDir, 'passive-knowledge.enc');

  try {
    // 1. User A trains a correction (Greenwich -> Loughton)
    await addTrainingFeedback({
      ownerId: 'owner-user-a-1111111111111111',
      verdict: 'wrong',
      filename: 'user-a-private.jpg',
      predictedPlace: "Sainsbury's Greenwich",
      predictedLat: 51.4911,
      predictedLon: 0.0133,
      actualPlace: "Sainsbury's Loughton, Old Station Road",
      actualCountryCode: 'GB',
      actualLat: 51.6431,
      actualLon: 0.0545,
      userNote: 'Low red-brick frontage by Loughton station',
      brands: ["Sainsbury's"]
    }, trainingPath);

    // 2. Passive street-level harvester learns real OSM architecture + Wikimedia street photos + Street View URL
    const mockStreetFetch = async (url) => {
      if (url.includes('overpass-api.de')) {
        return {
          ok: true,
          async json() {
            return {
              elements: [
                { tags: { highway: 'secondary', name: 'Old Station Road', ref: 'A121' } },
                { tags: { building: 'retail', 'building:material': 'brick', 'roof:shape': 'gabled' } },
                { tags: { shop: 'supermarket', name: "Sainsbury's", 'addr:postcode': 'IG10 4PE' } },
                { tags: { railway: 'station', name: 'Loughton' } }
              ]
            };
          }
        };
      }
      if (url.includes('commons.wikimedia.org')) {
        return {
          ok: true,
          async json() {
            return {
              query: {
                pages: {
                  99: { title: 'File:Sainsburys_Old_Station_Road_Loughton.jpg' }
                }
              }
            };
          }
        };
      }
      return { ok: true, async json() { return {}; } };
    };

    const harvested = await harvestPassiveKnowledgeForPlace({
      placeName: "Sainsbury's Loughton",
      city: 'Loughton',
      country: 'United Kingdom',
      countryCode: 'GB',
      lat: 51.6431,
      lon: 0.0545,
      brands: ["Sainsbury's"],
      customPath: passivePath,
      fetchImpl: mockStreetFetch
    });

    assert.ok(harvested.streets.includes('Old Station Road'));
    assert.ok(harvested.stations.includes('Loughton'));
    assert.ok(harvested.buildingMaterials.includes('brick'));
    assert.match(harvested.streetView.viewerUrl, /google\.com\/maps\/@\?api=1&map_action=pano&viewpoint=51\.643100,0\.054500/);

    // Verify passive-knowledge.enc is encrypted at rest (GFV1)
    const rawPassive = await fs.readFile(passivePath);
    assert.equal(rawPassive.subarray(0, 4).toString('ascii'), 'GFV1');
    assert.equal(rawPassive.includes(Buffer.from('Old Station Road')), false);

    // 3. Another user (User B) scans a Sainsbury's photo; LLM wrongly guesses Greenwich ->
    // Collective training AUTOMATICALLY demotes Greenwich, promotes Loughton to #1, and attaches Street View links!
    const mockWrongGuessVision = async () => ({
      ok: true,
      async json() {
        return {
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  summary: "Sainsbury's store in Greater London.",
                  detectedBrands: [{ name: "Sainsbury's", logoOrVisualCue: 'Orange signage', footprintRegion: 'UK' }],
                  candidates: [{
                    rank: 1,
                    precisionTier: 'exact_poi_or_address',
                    placeName: "Sainsbury's Greenwich",
                    city: 'London',
                    country: 'United Kingdom',
                    countryCode: 'GB',
                    lat: 51.4911,
                    lon: 0.0133,
                    radiusKm: 0.5,
                    confidence: 0.64,
                    searchQueries: ["Sainsbury's London"]
                  }]
                })
              }]
            }
          }]
        };
      }
    });

    const mockEmptyGround = async () => ({ ok: true, async json() { return { features: [], elements: [], query: { pages: {}, search: [] } }; } });
    const img = { buffer: createStrippedJpeg(64, 64, [240, 100, 10]), mimeType: 'image/jpeg' };

    const userBScan = await runForensicVisualPipeline({
      primaryImage: img,
      overrideConfig: { provider: 'gemini', apiKey: 'test-key' },
      analysisDepth: 'fast',
      trainingStorePath: trainingPath,
      passiveKnowledgePath: passivePath,
      fetchImpl: mockWrongGuessVision,
      groundingFetchImpl: mockEmptyGround
    });

    assert.equal(userBScan.pipeline.collectiveTrainingActive, true);
    assert.ok(userBScan.pipeline.trainingLessonsApplied >= 1);
    assert.ok(userBScan.pipeline.passiveProfilesApplied >= 1);
    assert.match(userBScan.candidates[0].placeName, /Loughton/i, 'Collective training from User A must promote Loughton above demoted Greenwich for User B!');
    assert.equal(userBScan.candidates[0].collectiveTrained, true);
    assert.match(userBScan.candidates[0].streetViewUrl, /google\.com\/maps\/@\?api=1&map_action=pano/);
    const greenwichCand = userBScan.candidates.find((c) => /Greenwich/i.test(c.placeName));
    assert.ok(greenwichCand?.collectiveWarning, 'Greenwich decoy must carry collective community warning');

    // 4. Verify /api/learning/status endpoint reports collective + passive stats cleanly
    const app = createApp({ dataDir: tempDir, trainingStorePath: trainingPath, passiveKnowledgePath: passivePath, enablePassiveHarvest: false });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const status = await fetch(`http://127.0.0.1:${server.address().port}/api/learning/status`).then((r) => r.json());
      assert.equal(status.collectiveTrainingActive, true);
      assert.equal(status.communityLessons, 1);
      assert.equal(status.passiveSpotsLearned, 1);
      assert.equal(buildGoogleStreetViewUrl(51.6431, 0.0545), 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=51.643100,0.054500');
      const passiveFound = await retrieveRelevantPassiveKnowledge({ brands: ["Sainsbury's"], countryCode: 'GB' }, 3, passivePath);
      assert.equal(passiveFound.length, 1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('works 100% free with ZERO AI subscription (explicit free mode AND automatic fallback on 429 quota error)', async () => {
  const tempDir = path.join(os.tmpdir(), `geoforensics-free-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const trainingPath = path.join(tempDir, 'training-memory.enc');
  const passivePath = path.join(tempDir, 'passive-knowledge.enc');

  const mockOpenWebFetch = async (url) => {
    if (url.includes('photon.komoot.io')) {
      return {
        ok: true,
        async json() {
          return {
            type: 'FeatureCollection',
            features: [{
              type: 'Feature',
              geometry: { coordinates: [0.0545, 51.6431] },
              properties: { name: "Sainsbury's", street: 'Old Station Road', city: 'Loughton', postcode: 'IG10 4PE', country: 'United Kingdom', countrycode: 'GB', osm_key: 'shop' }
            }]
          };
        }
      };
    }
    if (url.includes('en.wikipedia.org')) {
      return {
        ok: true,
        async json() {
          return {
            query: {
              search: [{ title: 'Loughton', snippet: 'Loughton is a town in Essex with postcode IG10.' }]
            }
          };
        }
      };
    }
    return { ok: true, async json() { return {}; } };
  };

  try {
    const img = { buffer: createStrippedJpeg(64, 64, [240, 110, 10]), mimeType: 'image/jpeg' };

    // 1. Explicit zero-subscription Free Mode (NO API key!)
    const freeScan = await runForensicVisualPipeline({
      primaryImage: img,
      filename: 'sainsburys-loughton-IG10-4PE.jpg',
      ocrText: "Sainsbury's IG10 4PE Old Station Road",
      overrideConfig: { provider: 'free' },
      trainingStorePath: trainingPath,
      passiveKnowledgePath: passivePath,
      groundingFetchImpl: mockOpenWebFetch
    });

    assert.equal(freeScan.freeMode, true);
    assert.equal(freeScan.provider, 'free');
    assert.ok(freeScan.matchedBrands.some((b) => b.id === 'sainsburys'));
    assert.ok(freeScan.candidates.length >= 1);
    assert.ok(Math.abs(freeScan.candidates[0].lat - 51.6431) < 0.01);
    assert.match(freeScan.candidates[0].streetViewUrl, /google\.com\/maps\/@\?api=1&map_action=pano/);

    // 2. Automatic graceful fallback when Gemini returns 429 Quota Exceeded!
    const mock429QuotaFail = async () => ({
      ok: false,
      status: 429,
      async json() { return { error: { message: 'Quota exceeded for quota metric' } }; }
    });

    const fallbackScan = await runForensicVisualPipeline({
      primaryImage: img,
      filename: 'sainsburys-loughton.jpg',
      ocrText: "Sainsbury's Loughton IG10 4PE",
      overrideConfig: { provider: 'gemini', apiKey: 'exhausted-key' },
      trainingStorePath: trainingPath,
      passiveKnowledgePath: passivePath,
      fetchImpl: mock429QuotaFail,
      groundingFetchImpl: mockOpenWebFetch
    });
    assert.equal(fallbackScan.freeMode, true);
    assert.match(fallbackScan.fallbackReason || '', /quota|429/i);
    assert.ok(fallbackScan.candidates.length >= 1);

    // 3. Free Always-On Chat with ZERO subscription + fallback on 429!
    const freeChat = await chatResearchWithLightGemini({
      message: "How do I tell UK vs Ireland apart, and check Sainsbury's IG10 4PE?",
      overrideConfig: { provider: 'gemini', apiKey: 'exhausted-key' },
      trainingStorePath: trainingPath,
      passiveKnowledgePath: passivePath,
      fetchImpl: mock429QuotaFail,
      groundingFetchImpl: mockOpenWebFetch
    });
    assert.equal(freeChat.freeMode, true);
    assert.equal(freeChat.model, 'open-web-forensics-free');
    assert.match(freeChat.reply, /UK vs Ireland|Penneys|IG10/i);
    assert.ok(freeChat.suggestedLocations.length >= 1);
    assert.ok(freeChat.webHits.some((w) => w.type === 'osm'));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
