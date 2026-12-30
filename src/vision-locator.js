import { countryCodeToFlag } from './geocoder.js';
import { buildCoordinateDetails } from './extractor.js';
import { haversineKm } from './astronomy.js';
import { groundVisionCandidates, applyGroundingSnap } from './grounding.js';
import { validateOllamaBaseUrl } from './security.js';

const GEMINI_FALLBACK_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'];

export const VISION_PROVIDERS = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini Vision',
    requiresApiKey: true,
    defaultModel: 'gemini-3-flash-preview',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com'
  },
  openai: {
    id: 'openai',
    label: 'OpenAI Vision',
    requiresApiKey: true,
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1'
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (Multi-Model)',
    requiresApiKey: true,
    defaultModel: 'google/gemini-2.5-flash',
    defaultBaseUrl: 'https://openrouter.ai/api/v1'
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (Local Offline Vision)',
    requiresApiKey: false,
    defaultModel: 'llama3.2-vision',
    defaultBaseUrl: 'http://127.0.0.1:11434'
  }
};

export const VISION_SYSTEM_PROMPT = `You are a world-class forensic OSINT photographic geolocator (combining GeoGuessr World Cup precision, Bellingcat chronolocation, architectural history, and micro-hardware forensics).
Examine EVERY macro and micro visual detail across all provided frames/crops before forming hypotheses:

1. Sun, Moon & Astronomy: solar azimuth & elevation from shadow vectors and length ratios, lighting color temperature, moon phase & crescent parallactic tilt (Northern vs Southern vs Equatorial), hemisphere deduction.
2. Bricks, Masonry & Exterior Architecture: exact brick bond (Flemish, English, Stretcher, Dutch cross), brick dimensions/color/mortar joints, stone type, stucco/render, roof pitch & tile profile (terracotta barrel, slate, corrugated metal, East Asian kawara, standing seam), gable style (stepped/bell/hipped), window style & opening mechanism, shutters, chimneys, gutters/downspouts.
3. Indoor & Micro-Hardware Forensics (crucial for indoor photos & video frames): electrical wall outlets/sockets (Types A–O, recessed Schuko, UK switched Type G, US NEMA, AU angled Type I), light switches (narrow toggle, wide rocker, UK bathroom pull-cord), window hardware (European single-lever Dreh-Kipp tilt-and-turn vs vertical sash vs casement), radiators/TRV valves/AC split units, door handles & Euro-cylinder locks, skirting/trim, household product brands/packaging, views through windows.
4. Roads, Paving & Infrastructure: driving side, centerline/edge line colors & dash patterns, crosswalk stripes, sidewalk paving (Dutch klinkers, Portuguese calçada, granite slabs, tactile paving patterns), curb profile, license plate dimensions/colors/bands, utility poles (slotted concrete, round wood, steel, transformer mounting), bollards, guardrails, street signs/fonts/chevrons, streetlamps, trash bins, mailboxes.
5. Language, Exact OCR & Brands: read EVERY visible character carefully—double-check ornate or small house numbers (do not confuse '1' with '3' or '7'; verify whether street number ranges make sense!), street plaques, shop names, scripts, diacritics, phone prefixes, domain TLDs (.nl, .co.uk, .de, .jp, .br), postal codes, currency formats, local chains.
6. Nature, Terrain & Geology: specific plant/tree genera (eucalyptus, olive, cypress, birch, Scots pine, coconut/date palm), grass seasonality, soil color (red outback, tropical laterite, volcanic, limestone), mountain/coastal geomorphology.
7. Landmarks & Cultural Cues: monuments, towers, church spires, transit liveries, bicycles, pedestrian clothing.
8. Systematic Elimination: narrow Continent -> Country -> City/Region -> Street/Exact Building, explicitly ruling out look-alike countries ("false friends") and calibrating radiusKm honestly (e.g. 0.03 km for an identified storefront/address, 2–15 km for city level, 150–600 km for regional architecture/indoor clues).

Return STRICT JSON only (no markdown prose outside JSON) matching this exact schema:
{
  "summary": "Concise 1-2 sentence synthesis of the location and strongest proof.",
  "deductionChain": {
    "regionNarrowing": "How broad region/continent was established",
    "countryNarrowing": "Specific national clues locking in the country",
    "localPinpointing": "City, street, house number, or landmark pinpointing logic",
    "ruledOut": ["Look-alike country/city ruled out and why"]
  },
  "sunAndAstronomy": {
    "sunDirection": "string or null",
    "shadowAnalysis": "string or null",
    "moonObservation": "string or null",
    "lightingTimeOfDay": "string or null",
    "hemisphereHint": "string or null"
  },
  "architecture": {
    "buildingMaterials": "string or null",
    "brickAndMasonry": "string or null",
    "roofStyle": "string or null",
    "windowAndFacadeClues": "string or null",
    "regionalStyle": "string or null"
  },
  "indoorForensics": {
    "electricalOutletsAndSwitches": "string or null",
    "windowsAndHandles": "string or null",
    "heatingAndCooling": "string or null",
    "doorsLocksAndTrim": "string or null",
    "householdBrandsAndItems": "string or null"
  },
  "infrastructure": {
    "drivingSide": "left | right | unknown",
    "roadMarkings": "string or null",
    "licensePlates": "string or null",
    "polesAndBollards": "string or null",
    "streetFurniture": "string or null"
  },
  "languageAndText": {
    "detectedText": ["exact OCR text snippets"],
    "scripts": ["scripts"],
    "languages": ["languages"],
    "brandsOrDomains": ["brands, URLs, or phone prefixes"]
  },
  "natureAndTerrain": {
    "vegetation": "string or null",
    "soilAndGeology": "string or null",
    "topography": "string or null",
    "climateZone": "string or null"
  },
  "landmarks": {
    "recognizableLandmarks": ["landmarks or named venues"],
    "culturalCues": "string or null"
  },
  "clues": [
    {
      "category": "Sun & Moon | Architecture | Indoor | Infrastructure | Language | Nature | Landmarks",
      "observation": "specific visual evidence seen",
      "implication": "exact geographic implication",
      "strength": "high | medium | low"
    }
  ],
  "candidates": [
    {
      "rank": 1,
      "precisionTier": "exact_poi_or_address | street_or_intersection | neighborhood | city | region | country",
      "placeName": "Exact venue/landmark/address or city/region name",
      "streetAddress": "Street + house number if known, else null",
      "city": "string or null",
      "region": "string or null",
      "country": "Country name",
      "countryCode": "2-letter ISO code",
      "lat": 0.0,
      "lon": 0.0,
      "radiusKm": 25,
      "confidence": 0.78,
      "searchQueries": ["1 to 3 specific OpenStreetMap search queries ordered most-specific first, e.g. 'ShopName Street City', 'ShopName City'"],
      "reasoning": "Why this candidate best fits all visual clues"
    }
  ]
}`;

const VERIFICATION_SYSTEM_PROMPT = `You are a senior forensic geolocation verifier performing Pass 2 quality control.
You are given the original photo (plus any high-resolution detail crops) alongside:
1. Pass 1's initial visual geolocation hypothesis and OCR readings.
2. Real-world OpenStreetMap (Photon) and Wikipedia geographic records retrieved near Pass 1's candidates.

Your job:
- Re-examine the photo pixels carefully to verify or correct Pass 1 against real-world ground truth.
- Pay special attention to misread house numbers (e.g. '141' vs '341' or '741'), exact street names, shop signs, facade widths, driving side, plug sockets, or architectural mismatches.
- If one of the real-world OpenStreetMap/Wikipedia records clearly matches the exact building/venue/landmark in the photo, adopt its exact verified street address, house number, and exact coordinates (lat, lon) and set radiusKm appropriately (e.g. 0.03 for an exact building/shop).
- If NONE of the real-world records match what is actually visible in the photo, reject those records and refine Pass 1 honestly without inventing false precision.
- Return the complete updated analysis in the EXACT same strict JSON schema as Pass 1.`;

export function detectConfiguredProvider(override = {}) {
  const reqProvider = String(override?.provider || '').trim().toLowerCase();
  const reqKey = String(override?.apiKey || '').trim();
  const reqModel = String(override?.model || '').trim();
  const reqBaseUrl = String(override?.baseUrl || '').trim();

  if (reqProvider && VISION_PROVIDERS[reqProvider]) {
    const spec = VISION_PROVIDERS[reqProvider];
    const resolvedKey = reqKey || getEnvKeyForProvider(reqProvider);
    if (!spec.requiresApiKey || resolvedKey) {
      // Security: Never allow request headers to override baseUrl for API-key cloud providers
      // (prevents SSRF and prevents exfiltrating server .env API keys to untrusted hosts).
      let safeBaseUrl = spec.defaultBaseUrl;
      if (reqProvider === 'ollama') {
        const candidateUrl = reqBaseUrl || getEnvBaseUrlForProvider('ollama') || spec.defaultBaseUrl;
        safeBaseUrl = validateOllamaBaseUrl(candidateUrl, process.env.ALLOW_REMOTE_OLLAMA === 'true');
      }
      return {
        provider: reqProvider,
        label: spec.label,
        apiKey: resolvedKey,
        model: reqModel || spec.defaultModel,
        baseUrl: safeBaseUrl.replace(/\/+$/, ''),
        source: reqKey || reqProvider === 'ollama' ? 'request' : 'env'
      };
    }
  }

  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    return {
      provider: 'gemini',
      label: VISION_PROVIDERS.gemini.label,
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      model: process.env.GEMINI_VISION_MODEL || VISION_PROVIDERS.gemini.defaultModel,
      baseUrl: VISION_PROVIDERS.gemini.defaultBaseUrl,
      source: 'env'
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      label: VISION_PROVIDERS.openai.label,
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_VISION_MODEL || VISION_PROVIDERS.openai.defaultModel,
      baseUrl: VISION_PROVIDERS.openai.defaultBaseUrl,
      source: 'env'
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: 'openrouter',
      label: VISION_PROVIDERS.openrouter.label,
      apiKey: process.env.OPENROUTER_API_KEY,
      model: process.env.OPENROUTER_VISION_MODEL || VISION_PROVIDERS.openrouter.defaultModel,
      baseUrl: VISION_PROVIDERS.openrouter.defaultBaseUrl,
      source: 'env'
    };
  }
  if (process.env.OLLAMA_URL) {
    return {
      provider: 'ollama',
      label: VISION_PROVIDERS.ollama.label,
      apiKey: '',
      model: process.env.OLLAMA_VISION_MODEL || VISION_PROVIDERS.ollama.defaultModel,
      baseUrl: process.env.OLLAMA_URL.replace(/\/+$/, ''),
      source: 'env'
    };
  }

  return null;
}

function getEnvKeyForProvider(provider) {
  if (provider === 'gemini') return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  if (provider === 'openai') return process.env.OPENAI_API_KEY || '';
  if (provider === 'openrouter') return process.env.OPENROUTER_API_KEY || '';
  return '';
}

function getEnvBaseUrlForProvider(provider) {
  if (provider === 'ollama') return process.env.OLLAMA_URL || '';
  return '';
}

function stripJsonFences(rawText) {
  const s = String(rawText || '').trim();
  const fenceMatch = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) return fenceMatch[1].trim();
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return s.slice(firstBrace, lastBrace + 1);
  }
  return s;
}

function defaultRadiusForTier(tier) {
  if (tier === 'exact_poi_or_address') return 0.05;
  if (tier === 'street_or_intersection') return 0.3;
  if (tier === 'neighborhood') return 2;
  if (tier === 'city') return 15;
  if (tier === 'region') return 120;
  return 50;
}

function normalizeCandidate(c, idx) {
  const lat = Number(c?.lat);
  const lon = Number(c?.lon);
  const validCoords = Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  const tier = typeof c?.precisionTier === 'string' ? c.precisionTier : null;
  const parsedRadius = Number(c?.radiusKm);
  const clampedRadius = Math.max(
    0.02,
    Math.min(5000, Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : defaultRadiusForTier(tier))
  );
  const rawConf = Number(c?.confidence);
  const confidence = Number.isFinite(rawConf)
    ? Math.max(0, Math.min(1, rawConf > 1 ? rawConf / 100 : rawConf))
    : 0.5;
  const countryCode = typeof c?.countryCode === 'string'
    ? c.countryCode.trim().toUpperCase().slice(0, 2)
    : '';

  return {
    rank: Number(c?.rank) || idx + 1,
    precisionTier: typeof c?.precisionTier === 'string' ? c.precisionTier : null,
    placeName: c?.placeName || c?.city || c?.country || `Candidate ${idx + 1}`,
    streetAddress: c?.streetAddress || null,
    city: c?.city || null,
    region: c?.region || null,
    country: c?.country || null,
    countryCode: countryCode || null,
    flag: countryCodeToFlag(countryCode),
    lat: validCoords ? Number(lat.toFixed(6)) : null,
    lon: validCoords ? Number(lon.toFixed(6)) : null,
    coordinates: validCoords ? buildCoordinateDetails(lat, lon) : null,
    radiusKm: clampedRadius,
    confidence: Number(confidence.toFixed(2)),
    searchQueries: Array.isArray(c?.searchQueries)
      ? c.searchQueries.filter((q) => typeof q === 'string' && q.trim()).slice(0, 4)
      : [],
    reasoning: c?.reasoning || '',
    grounding: c?.grounding || null
  };
}

export function parseVisionResponse(rawText) {
  const cleaned = stripJsonFences(rawText);
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Vision model returned non-JSON output: ${err.message}`);
  }

  const rawCandidates = Array.isArray(parsed?.candidates) ? parsed.candidates : [];
  const candidates = rawCandidates
    .map((c, idx) => normalizeCandidate(c, idx))
    .filter((c) => c.lat !== null && c.lon !== null)
    .slice(0, 3);

  return {
    summary: typeof parsed?.summary === 'string' ? parsed.summary : '',
    deductionChain: parsed?.deductionChain || null,
    sunAndAstronomy: parsed?.sunAndAstronomy || null,
    architecture: parsed?.architecture || null,
    indoorForensics: parsed?.indoorForensics || null,
    infrastructure: parsed?.infrastructure || null,
    languageAndText: parsed?.languageAndText || null,
    natureAndTerrain: parsed?.natureAndTerrain || null,
    landmarks: parsed?.landmarks || null,
    clues: Array.isArray(parsed?.clues) ? parsed.clues : [],
    candidates
  };
}

function buildUserContextPrompt(contextMetadata = {}, imageCount = 1) {
  const notes = [];
  if (imageCount > 1) {
    notes.push(`Provided ${imageCount} visual frames/crops of the same scene (full image + high-res detail crops or video keyframes). Fuse clues across ALL frames.`);
  }
  if (contextMetadata.mediaType === 'video') {
    notes.push('Source media is a multi-frame video clip; combine indoor, window-view, signage, and lighting clues across all keyframes.');
  }
  if (contextMetadata.timestamp) notes.push(`Capture time (metadata): ${contextMetadata.timestamp}`);
  if (contextMetadata.camera) notes.push(`Camera: ${contextMetadata.camera}`);
  if (contextMetadata.direction) notes.push(`Compass bearing: ${contextMetadata.direction}`);
  if (contextMetadata.hints) notes.push(`IPTC/XMP text hints: ${JSON.stringify(contextMetadata.hints)}`);
  if (contextMetadata.localVisual) notes.push(`Pre-computed pixel cues: ${JSON.stringify(contextMetadata.localVisual)}`);

  return notes.length > 0
    ? `Perform a deep forensic geolocation analysis. Non-GPS context:\n${notes.join('\n')}\nRespond with strict JSON only.`
    : 'Perform a deep forensic geolocation analysis (sun, moon, shadows, bricks, window/plug hardware, roads, exact OCR text/numbers, trees, soil, landmarks) and respond with strict JSON only.';
}

async function callVisionModel({
  images,
  systemPrompt,
  userPrompt,
  config,
  fetchImpl = fetch
}) {
  const encodedImages = images.map((img) => ({
    base64: Buffer.from(img.buffer).toString('base64'),
    mimeType: img.mimeType || 'image/jpeg'
  }));

  let rawText = '';
  let usedModel = config.model;

  if (config.provider === 'gemini') {
    const candidateModels = [
      config.model,
      ...GEMINI_FALLBACK_MODELS.filter((m) => m !== config.model)
    ];
    let lastError = null;

    const userParts = [
      { text: userPrompt },
      ...encodedImages.map((img) => ({
        inline_data: { mime_type: img.mimeType, data: img.base64 }
      }))
    ];

    for (const modelName of candidateModels) {
      const url = `${config.baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: userParts }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: 'application/json'
          }
        }),
        signal: AbortSignal.timeout(55000)
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error?.message || `Gemini HTTP ${res.status}`;
        if ((res.status === 404 || res.status === 429 || res.status === 503) && modelName !== candidateModels[candidateModels.length - 1]) {
          lastError = new Error(msg);
          continue;
        }
        throw new Error(msg);
      }
      usedModel = modelName;
      rawText = (data?.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('');
      lastError = null;
      break;
    }
    if (lastError) throw lastError;
  } else if (config.provider === 'openai' || config.provider === 'openrouter') {
    const url = `${config.baseUrl}/chat/completions`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    };
    if (config.provider === 'openrouter') {
      headers['HTTP-Referer'] = process.env.PUBLIC_URL || 'https://international-photo-locator.app';
      headers['X-Title'] = 'International Photo Locator';
    }
    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.15,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              { type: 'text', text: userPrompt },
              ...encodedImages.map((img) => ({
                type: 'image_url',
                image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'high' }
              }))
            ]
          }
        ]
      }),
      signal: AbortSignal.timeout(55000)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message || `${config.label} HTTP ${res.status}`);
    }
    rawText = data?.choices?.[0]?.message?.content || '';
  } else if (config.provider === 'ollama') {
    const url = `${config.baseUrl}/api/chat`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: userPrompt,
            images: encodedImages.map((img) => img.base64)
          }
        ]
      }),
      signal: AbortSignal.timeout(95000)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Ollama HTTP ${res.status}`);
    }
    rawText = data?.message?.content || '';
  } else {
    throw new Error(`Unsupported vision provider: ${config.provider}`);
  }

  return { rawText, usedModel };
}

/**
 * Single-pass backwards-compatible visual geolocation helper.
 */
export async function analyzePhotoVisually(
  imageBuffer,
  mimeType = 'image/jpeg',
  contextMetadata = {},
  overrideConfig = {},
  fetchImpl = fetch
) {
  const config = detectConfiguredProvider(overrideConfig);
  if (!config) {
    throw new Error('No AI Vision provider configured. Open AI Vision Settings to add a Gemini, OpenAI, OpenRouter, or local Ollama model.');
  }

  const userPrompt = buildUserContextPrompt(contextMetadata, 1);
  const { rawText, usedModel } = await callVisionModel({
    images: [{ buffer: imageBuffer, mimeType }],
    systemPrompt: VISION_SYSTEM_PROMPT,
    userPrompt,
    config,
    fetchImpl
  });

  const parsed = parseVisionResponse(rawText);
  return {
    provider: config.provider,
    providerLabel: config.label,
    model: usedModel,
    ...parsed
  };
}

/**
 * Multi-Stage Forensic Visual Geolocation Pipeline:
 *   Stage 1: Multi-Image / High-Res Detail Crop Forensic Vision Scan
 *   Stage 2: Live OpenStreetMap (Photon) & Wikipedia Ground-Truth Pinpointing
 *   Stage 3: Pass 2 Visual Verification & OCR/Address Disambiguation
 */
export async function runForensicVisualPipeline({
  primaryImage,
  extraImages = [],
  contextMetadata = {},
  overrideConfig = {},
  analysisDepth = 'deep',
  fetchImpl = fetch,
  groundingFetchImpl = fetch
}) {
  const config = detectConfiguredProvider(overrideConfig);
  if (!config) {
    throw new Error('No AI Vision provider configured. Open AI Vision Settings to add a Gemini, OpenAI, OpenRouter, or local Ollama model.');
  }

  const allImages = [
    primaryImage,
    ...(Array.isArray(extraImages) ? extraImages.slice(0, 4) : [])
  ].filter((img) => img && img.buffer);

  if (allImages.length === 0) {
    throw new Error('No image buffer provided for visual analysis.');
  }

  // Stage 1: Multi-frame Forensic Pass 1
  const pass1Prompt = buildUserContextPrompt(contextMetadata, allImages.length);
  const pass1Call = await callVisionModel({
    images: allImages,
    systemPrompt: VISION_SYSTEM_PROMPT,
    userPrompt: pass1Prompt,
    config,
    fetchImpl
  });

  const pass1Parsed = parseVisionResponse(pass1Call.rawText);

  // Stage 2: Ground-Truth Lookup on OpenStreetMap Photon + Wikipedia
  const groundedStage = await groundVisionCandidates(pass1Parsed.candidates, groundingFetchImpl);
  let finalResult = {
    ...pass1Parsed,
    candidates: groundedStage.candidates
  };
  let passesRun = 1;
  let finalModel = pass1Call.usedModel;

  // Stage 3: Pass 2 Forensic Verification when deep mode is active and grounding hits or uncertainty exist
  const topConf = finalResult.candidates[0]?.confidence ?? 0;
  const shouldRunPass2 = analysisDepth !== 'fast'
    && (groundedStage.allHits.length > 0 || (finalResult.candidates.length > 0 && topConf < 0.85));

  if (shouldRunPass2) {
    try {
      const hitLines = groundedStage.allHits.slice(0, 6).map((h, i) => (
        `[${i + 1}] ${h.source}: "${h.formattedLabel}" -> lat=${h.lat}, lon=${h.lon} (house=${h.housenumber || 'n/a'}, street=${h.street || 'n/a'}, country=${h.countryCode || 'n/a'}, dist=${h.distKm ?? '?'}km)`
      ));

      const verifyPrompt = [
        'PASS 1 INITIAL HYPOTHESIS:',
        JSON.stringify({
          summary: pass1Parsed.summary,
          detectedText: pass1Parsed.languageAndText?.detectedText || [],
          candidates: pass1Parsed.candidates.map((c) => ({
            rank: c.rank,
            precisionTier: c.precisionTier,
            placeName: c.placeName,
            streetAddress: c.streetAddress,
            city: c.city,
            country: c.country,
            countryCode: c.countryCode,
            lat: c.lat,
            lon: c.lon,
            confidence: c.confidence
          }))
        }),
        hitLines.length > 0
          ? `REAL-WORLD OPENSTREETMAP / WIKIPEDIA RECORDS FOUND NEARBY:\n${hitLines.join('\n')}`
          : 'No exact POI match returned from OSM search; double-check all visual clues, OCR digits, architecture, and regional details for contradictions.',
        'Re-inspect the image(s) carefully, resolve any OCR digit errors or look-alike country traps, adopt exact verified OSM/Wikipedia coordinates ONLY if they genuinely match the visible scene, and return the complete final strict JSON.'
      ].join('\n\n');

      // Send primary image + up to 2 detail crops/frames for crisp OCR & hardware verification
      const pass2Call = await callVisionModel({
        images: allImages.slice(0, 3),
        systemPrompt: VERIFICATION_SYSTEM_PROMPT,
        userPrompt: verifyPrompt,
        config,
        fetchImpl
      });

      const pass2Parsed = parseVisionResponse(pass2Call.rawText);
      if (pass2Parsed.candidates.length > 0) {
        const regrounded = await groundVisionCandidates(pass2Parsed.candidates, groundingFetchImpl);
        // Also snap any Pass 2 candidate that adopted coordinates within 150m of a Stage 2 grounding record
        const snappedCandidates = regrounded.candidates.map((cand) => {
          if (cand.grounding?.verified || typeof cand.lat !== 'number' || typeof cand.lon !== 'number') {
            return cand;
          }
          const nearHit = groundedStage.allHits.find(
            (h) => haversineKm(cand.lat, cand.lon, h.lat, h.lon) <= 0.15
          );
          return nearHit ? applyGroundingSnap(cand, nearHit) : cand;
        });

        finalResult = {
          summary: pass2Parsed.summary || pass1Parsed.summary,
          deductionChain: pass2Parsed.deductionChain || pass1Parsed.deductionChain,
          sunAndAstronomy: pass2Parsed.sunAndAstronomy || pass1Parsed.sunAndAstronomy,
          architecture: pass2Parsed.architecture || pass1Parsed.architecture,
          indoorForensics: pass2Parsed.indoorForensics || pass1Parsed.indoorForensics,
          infrastructure: pass2Parsed.infrastructure || pass1Parsed.infrastructure,
          languageAndText: pass2Parsed.languageAndText || pass1Parsed.languageAndText,
          natureAndTerrain: pass2Parsed.natureAndTerrain || pass1Parsed.natureAndTerrain,
          landmarks: pass2Parsed.landmarks || pass1Parsed.landmarks,
          clues: pass2Parsed.clues?.length ? pass2Parsed.clues : pass1Parsed.clues,
          candidates: snappedCandidates
        };
        passesRun = 2;
        finalModel = pass2Call.usedModel;
      }
    } catch {
      // Gracefully keep Pass 1 + Stage 2 grounded result if Pass 2 times out or hits rate limits
    }
  }

  const anyGrounded = finalResult.candidates.some((c) => c.grounding?.verified);

  return {
    provider: config.provider,
    providerLabel: config.label,
    model: finalModel,
    pipeline: {
      passes: passesRun,
      framesAnalyzed: allImages.length,
      grounded: anyGrounded,
      groundingCandidatesChecked: groundedStage.allHits.length
    },
    ...finalResult
  };
}

export async function testVisionConnection(overrideConfig = {}, fetchImpl = fetch) {
  const config = detectConfiguredProvider(overrideConfig);
  if (!config) {
    return { ok: false, error: 'No API key or provider configured.' };
  }

  try {
    if (config.provider === 'gemini') {
      const candidateModels = [
        config.model,
        ...GEMINI_FALLBACK_MODELS.filter((m) => m !== config.model)
      ];
      let lastErr = 'Connection failed';
      for (const modelName of candidateModels) {
        const url = `${config.baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }],
            generationConfig: { maxOutputTokens: 64 }
          }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await res.json();
        if (res.ok) {
          return { ok: true, provider: config.provider, model: modelName, message: `Connected to ${config.label} (${modelName}).` };
        }
        lastErr = data?.error?.message || `HTTP ${res.status}`;
        if (res.status !== 404 && res.status !== 429 && res.status !== 503) break;
      }
      return { ok: false, error: lastErr };
    }

    if (config.provider === 'openai' || config.provider === 'openrouter') {
      const url = `${config.baseUrl}/models`;
      const res = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${config.apiKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const text = await res.text();
        return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 160)}` };
      }
      return { ok: true, provider: config.provider, model: config.model, message: `Connected to ${config.label} (${config.model}).` };
    }

    if (config.provider === 'ollama') {
      const url = `${config.baseUrl}/api/tags`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: `Ollama HTTP ${res.status}` };
      const models = (data?.models || []).map((m) => m.name);
      return {
        ok: true,
        provider: 'ollama',
        model: config.model,
        availableModels: models,
        message: `Connected to Ollama (${models.length} model${models.length === 1 ? '' : 's'} installed).`
      };
    }

    return { ok: false, error: `Unsupported provider: ${config.provider}` };
  } catch (err) {
    return { ok: false, error: err?.message || 'Connection failed' };
  }
}
