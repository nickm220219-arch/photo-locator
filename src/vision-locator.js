import { countryCodeToFlag } from './geocoder.js';
import { buildCoordinateDetails } from './extractor.js';
import { haversineKm } from './astronomy.js';
import {
  groundVisionCandidates,
  applyGroundingSnap,
  isGenericChainCandidate,
  queryPhoton
} from './grounding.js';
import {
  runWebResearchForCandidates,
  searchWikipediaSnippets
} from './web-research.js';
import {
  retrieveRelevantTrainingMemory,
  formatTrainingLessonsForPrompt
} from './training-store.js';
import {
  retrieveRelevantPassiveKnowledge,
  formatPassiveKnowledgeForPrompt,
  buildGoogleStreetViewUrl
} from './passive-learner.js';
import {
  runFreeOpenWebLocator,
  runFreeOpenWebChat
} from './free-engine.js';
import { validateOllamaBaseUrl } from './security.js';
import {
  BRAND_FORENSIC_PROMPT_BLOCK,
  computePrecisionMetrics,
  matchDetectedBrands
} from './brand-intelligence.js';

const GEMINI_FALLBACK_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
export const LIGHT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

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
8. Systematic Elimination & Honest General-Area Precision: narrow Continent -> Country -> City/Region -> Street/Exact Building, ruling out look-alike countries ("false friends").
   - CRITICAL HONESTY & ANTI-FAMOUS-BRANCH RULE:
     * NEVER default to a famous flagship branch of a retail chain (such as Sainsbury's Greenwich Millennium, Sainsbury's Camden, or Oxford Street) unless you see unmistakable visual proof of THAT exact branch (e.g., its exact road name, nearby landmark like IKEA/Odeon IMAX, or unique verified architecture)!
     * Chain stores like Sainsbury's, Tesco, Asda, Morrisons, Greggs, and Boots have hundreds of look-alike branches across the UK (e.g. Loughton, Chingford, Ilford, Greenwich, Clapham, etc.).
     * If the exact town/street/station/neighboring shop IS readable or uniquely identifiable, put it in streetAddress, searchQueries, and webSearchQueries.
     * If the exact branch CANNOT be proven with certainty from the pixels alone, DO NOT guess a single branch! Give 3 to 5 DIFFERENT, spatially distinct plausible locations in "candidates" (ranked from most plausible general area / branch to alternative plausible areas/branches where the photo could have been taken!), each with its own realistic radiusKm and honest reasoning, plus descriptive webSearchQueries so our live web researcher can check them!
${BRAND_FORENSIC_PROMPT_BLOCK}

Return STRICT JSON only (no markdown prose outside JSON) matching this exact schema:
{
  "summary": "Concise 1-2 sentence synthesis of the location (or general area) and strongest visual proof.",
  "webSearchQueries": ["1 to 3 web/Wikipedia/OSM search queries combining visible store/landmark names + architectural features + town/region clues to research similar locations"],
  "detectedBrands": [
    {
      "name": "Exact store/brand/organization name (e.g. Sainsbury's, Tesco Express, Greggs, Boots, TfL)",
      "logoOrVisualCue": "Specific logo color, badge, font, price tag, or van livery seen",
      "footprintRegion": "Where this brand operates (e.g. United Kingdom only, Northern England only)"
    }
  ],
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
      "placeName": "Exact venue/landmark/address OR General Area name if exact spot is unknown",
      "generalArea": "Broader general area description (e.g. 'Greater London, UK' or 'Northern England, UK')",
      "streetAddress": "Street + house number ONLY if genuinely known/readable, else null",
      "city": "string or null",
      "region": "string or null",
      "country": "Country name",
      "countryCode": "2-letter ISO code",
      "lat": 0.0,
      "lon": 0.0,
      "radiusKm": 25,
      "confidence": 0.78,
      "whatWouldNarrowFurther": "If exact address is unknown, 1 short phrase on what clue is missing (else null)",
      "searchQueries": ["1 to 3 specific OpenStreetMap search queries ordered most-specific first, e.g. 'Sainsburys Local Clapham High Street London'"],
      "reasoning": "Why this candidate or general area best fits all visual & brand clues"
    }
  ]
}`;

const VERIFICATION_SYSTEM_PROMPT = `You are a senior forensic geolocation verifier performing Pass 2 Web & Visual Fact-Checking.
You are given the user's photo (plus any high-res detail crops) alongside:
1. Pass 1's initial visual geolocation hypothesis and OCR readings.
2. Live web research results: OpenStreetMap (Photon) records, Similar Candidate Branches across the region, Wikipedia web snippets, and the REAL surrounding streets, transit stations, and neighboring shops around Pass 1's top candidates.
3. Optionally, a REAL geotagged Wikimedia Commons street-level reference photo taken at Candidate #1's coordinates (if provided, it is always the FINAL image attached).

CRITICAL VERIFICATION RULES:
- Compare the user's photo carefully against the real-world surrounding context AND any Wikimedia reference photo!
- Example of catching a famous-branch trap: if Pass 1 guessed "Sainsbury's Greenwich", check the real OSM surroundings for Greenwich (e.g. Bugsby's Way, IKEA, Charlton Retail Park) and any reference photo. If the user's photo shows a suburban town street / different facade / different car park that does NOT match Greenwich, REJECT Greenwich immediately!
- Check all Similar Locations & Wikipedia snippets retrieved from the web — if a different branch (e.g. Loughton Old Station Road) clearly matches the photo's clues/surroundings, select that verified branch and adopt its exact coordinates!
- If multiple similar branches could match and NONE can be 100% proven from the pixels, DO NOT return only one guess! Return 3 to 5 genuinely DIFFERENT plausible locations in "candidates": rank 1 as the honest General Area (with realistic radiusKm) OR strongest match, followed by distinct alternative branches/towns where the photo could also have been taken!
- Also fix any misread OCR digits (e.g. '141' vs '341') when OSM records clearly match the exact unique storefront.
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
  const groundedVerified = Boolean(c?.grounding?.verified);
  const finalRadiusKm = Number(clampedRadius.toFixed(2));
  const { precisionPct, precisionLabel, isExact } = computePrecisionMetrics(finalRadiusKm, tier, groundedVerified);
  const confidencePct = Math.round(confidence * 100);
  const generalArea = c?.generalArea
    || [c?.city, c?.region, c?.country].filter(Boolean).join(', ')
    || c?.placeName
    || null;

  return {
    rank: Number(c?.rank) || idx + 1,
    precisionTier: tier,
    isExact,
    precisionPct,
    precisionLabel,
    confidencePct,
    placeName: c?.placeName || c?.city || c?.country || `Candidate ${idx + 1}`,
    generalArea,
    streetAddress: c?.streetAddress || null,
    city: c?.city || null,
    region: c?.region || null,
    country: c?.country || null,
    countryCode: countryCode || null,
    flag: countryCodeToFlag(countryCode),
    lat: validCoords ? Number(lat.toFixed(6)) : null,
    lon: validCoords ? Number(lon.toFixed(6)) : null,
    coordinates: validCoords ? buildCoordinateDetails(lat, lon) : null,
    radiusKm: finalRadiusKm,
    confidence: Number(confidence.toFixed(2)),
    whatWouldNarrowFurther: c?.whatWouldNarrowFurther || null,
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
    .slice(0, 5);

  const baseResult = {
    summary: typeof parsed?.summary === 'string' ? parsed.summary : '',
    webSearchQueries: Array.isArray(parsed?.webSearchQueries)
      ? parsed.webSearchQueries.filter((q) => typeof q === 'string' && q.trim()).slice(0, 4)
      : [],
    detectedBrands: Array.isArray(parsed?.detectedBrands) ? parsed.detectedBrands : [],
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
  baseResult.matchedBrands = matchDetectedBrands(baseResult);
  return baseResult;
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
  thinkingBudget = 768,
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
      const supportsThinkingBudget = /gemini-3|gemini-2\.5/i.test(modelName);
      const genConfig = {
        temperature: 0.12,
        responseMimeType: 'application/json'
      };
      if (supportsThinkingBudget && Number.isFinite(thinkingBudget) && thinkingBudget >= 0) {
        genConfig.thinkingConfig = { thinkingBudget };
      }

      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: userParts }],
          generationConfig: genConfig
        }),
        signal: AbortSignal.timeout(45000)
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

function refreshCandidateMetrics(candidates = []) {
  return candidates.map((cand, idx) => {
    const metrics = computePrecisionMetrics(cand.radiusKm, cand.precisionTier, Boolean(cand.grounding?.verified));
    const streetViewUrl = (typeof cand.lat === 'number' && typeof cand.lon === 'number')
      ? buildGoogleStreetViewUrl(cand.lat, cand.lon)
      : null;
    return {
      ...cand,
      rank: idx + 1,
      ...metrics,
      streetViewUrl,
      confidencePct: Math.round((cand.confidence || 0) * 100)
    };
  });
}

/**
 * Applies collective community training directly onto candidate scores & alternatives so
 * when ANY user corrects a false branch (e.g. Greenwich -> Loughton), EVERY user benefits!
 */
function applyCollectiveMemoryAdjustment(candidates = [], lessons = [], matchedBrands = []) {
  if (!Array.isArray(candidates) || candidates.length === 0 || !Array.isArray(lessons) || lessons.length === 0) {
    return candidates;
  }

  const brandNames = new Set((matchedBrands || []).map((b) => String(b.name || b).toLowerCase()));
  const adjusted = candidates.map((c) => ({ ...c }));

  for (const cand of adjusted) {
    const candLabel = `${cand.placeName || ''} ${cand.streetAddress || ''} ${cand.city || ''}`.toLowerCase();
    for (const lesson of lessons) {
      const sharesBrand = !lesson.brands?.length
        || lesson.brands.some((b) => brandNames.has(String(b).toLowerCase()));
      if (!sharesBrand) continue;

      // 1. Boost if this candidate matches a collectively confirmed / corrected actual location
      const matchesActualCoords = (
        typeof cand.lat === 'number' && typeof cand.lon === 'number'
        && typeof lesson.actualLat === 'number' && typeof lesson.actualLon === 'number'
        && haversineKm(cand.lat, cand.lon, lesson.actualLat, lesson.actualLon) <= 0.45
      );
      const actualName = String(lesson.actualPlace || (lesson.verdict === 'correct' ? lesson.predictedPlace : '') || '').toLowerCase();
      const matchesActualName = actualName.length >= 4 && candLabel.includes(actualName.split(',')[0].trim());

      if ((lesson.verdict === 'correct' || lesson.actualPlace) && (matchesActualCoords || matchesActualName)) {
        const boost = Math.min(0.14, 0.06 + (lesson.consensusCount || 1) * 0.02);
        cand.confidence = Math.min(0.99, Number(((cand.confidence || 0.6) + boost).toFixed(2)));
        cand.collectiveTrained = true;
        cand.collectiveVotes = (cand.collectiveVotes || 0) + (lesson.consensusCount || 1);
      }

      // 2. Penalize if this candidate matches a collectively marked WRONG guess (e.g. Greenwich decoy!)
      if (lesson.verdict === 'wrong' && !matchesActualCoords && !matchesActualName) {
        const wrongCoords = (
          typeof cand.lat === 'number' && typeof cand.lon === 'number'
          && typeof lesson.predictedLat === 'number' && typeof lesson.predictedLon === 'number'
          && haversineKm(cand.lat, cand.lon, lesson.predictedLat, lesson.predictedLon) <= 0.45
        );
        const wrongName = String(lesson.predictedPlace || '').toLowerCase();
        const matchesWrongName = wrongName.length >= 5 && candLabel.includes(wrongName.split(',')[0].trim());
        if (wrongCoords || matchesWrongName) {
          cand.confidence = Math.max(0.18, Number(((cand.confidence || 0.6) - 0.18).toFixed(2)));
          cand.collectiveWarning = `Community trained: previously misidentified here (actual was "${lesson.actualPlace || 'elsewhere'}").`;
        }
      }
    }
  }

  // 3. If a collective correction points to a real alternative branch with coordinates not yet listed, add it!
  for (const lesson of lessons) {
    if (adjusted.length >= 5) break;
    if ((lesson.verdict !== 'wrong' && lesson.verdict !== 'imprecise') || !lesson.actualPlace) continue;
    if (typeof lesson.actualLat !== 'number' || typeof lesson.actualLon !== 'number') continue;
    const sharesBrand = lesson.brands?.some((b) => brandNames.has(String(b).toLowerCase()));
    if (!sharesBrand) continue;

    const alreadyListed = adjusted.some((c) => (
      typeof c.lat === 'number' && typeof c.lon === 'number'
      && haversineKm(c.lat, c.lon, lesson.actualLat, lesson.actualLon) <= 0.6
    ));
    if (!alreadyListed) {
      adjusted.push(normalizeCandidate({
        rank: adjusted.length + 1,
        precisionTier: 'exact_poi_or_address',
        placeName: lesson.actualPlace,
        countryCode: lesson.actualCountryCode || adjusted[0]?.countryCode || null,
        lat: lesson.actualLat,
        lon: lesson.actualLon,
        radiusKm: 0.15,
        confidence: Math.min(0.86, Number((0.68 + (lesson.consensusCount || 1) * 0.04).toFixed(2))),
        reasoning: `Suggested by collective community training (${lesson.consensusCount || 1} report${(lesson.consensusCount || 1) === 1 ? '' : 's'})${lesson.userNote ? `: ${lesson.userNote}` : '.'}`
      }, adjusted.length));
      adjusted[adjusted.length - 1].collectiveTrained = true;
      adjusted[adjusted.length - 1].collectiveVotes = lesson.consensusCount || 1;
    }
  }

  // Re-sort by confidence when collective warning demoted #1 or boosted a verified branch
  adjusted.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
  return refreshCandidateMetrics(adjusted.slice(0, 5));
}

/**
 * Guarantees multiple distinct plausible locations whenever the exact spot is uncertain!
 * Pulls spatially distinct alternatives from live OpenStreetMap similarLocations so the user
 * always sees multiple different places where the photo could have been taken.
 */
function ensureDiverseAlternatives(candidates = [], similarLocations = []) {
  if (!Array.isArray(candidates) || candidates.length === 0) return candidates;
  const top = candidates[0];
  const isUncertain = !top.isExact || !top.grounding?.verified || (top.confidence || 0) < 0.90 || top.genericChainGuardTriggered;
  if (!isUncertain && candidates.length >= 2) return candidates.slice(0, 5);

  const result = [...candidates];
  const isDistinct = (lat, lon) => result.every((existing) => (
    typeof existing.lat !== 'number' || typeof existing.lon !== 'number'
    || haversineKm(existing.lat, existing.lon, lat, lon) >= 0.8
  ));

  for (const sim of (Array.isArray(similarLocations) ? similarLocations : [])) {
    if (result.length >= 5) break;
    if (typeof sim.lat !== 'number' || typeof sim.lon !== 'number') continue;
    if (!isDistinct(sim.lat, sim.lon)) continue;

    const fallbackConf = Math.max(0.22, Number(((top.confidence || 0.65) - 0.12 * result.length).toFixed(2)));
    result.push(normalizeCandidate({
      rank: result.length + 1,
      precisionTier: sim.street ? 'street_or_intersection' : 'city',
      placeName: sim.city ? `${sim.name} (${sim.city})` : sim.name,
      generalArea: [sim.city, sim.country].filter(Boolean).join(', ') || top.generalArea,
      streetAddress: sim.street || null,
      city: sim.city || null,
      country: sim.country || top.country,
      countryCode: sim.countryCode || top.countryCode,
      lat: sim.lat,
      lon: sim.lon,
      radiusKm: sim.street ? 0.35 : 5,
      confidence: fallbackConf,
      reasoning: `Alternative matching location found via live OpenStreetMap web research (${sim.formattedLabel}).`
    }, result.length));
  }

  return refreshCandidateMetrics(result.slice(0, 5));
}

/**
 * Multi-Stage Forensic Visual Geolocation Pipeline:
 *   Stage 1: Multi-Image / High-Res Detail Crop Forensic Vision Scan (with tuned thinking budget for speed)
 *   Stage 2: Live OpenStreetMap (Photon + Overpass Multi-Brand) & Wikipedia Ground-Truth Pinpointing
 *   Stage 3: Smart Conditional Pass 2 Visual Verification (fast-skipped when OSM already achieves high-score lock)
 */
export async function runForensicVisualPipeline({
  primaryImage,
  extraImages = [],
  filename = 'photo.jpg',
  ocrText = '',
  contextMetadata = {},
  overrideConfig = {},
  analysisDepth = 'deep',
  trainingStorePath = null,
  passiveKnowledgePath = null,
  fetchImpl = fetch,
  groundingFetchImpl = fetch
}) {
  const startedAt = Date.now();
  const explicitFree = String(overrideConfig?.provider || '').trim().toLowerCase() === 'free';
  const config = explicitFree ? null : detectConfiguredProvider(overrideConfig);

  // Zero-subscription Free Open-Web Mode: works with NO API key and NO paid subscription!
  if (explicitFree || !config) {
    return runFreeOpenWebLocator({
      filename,
      contextMetadata,
      ocrText: ocrText || contextMetadata?.localVisual?.ocrText || '',
      trainingStorePath,
      passiveKnowledgePath,
      fallbackReason: explicitFree ? null : 'No paid AI key set — using built-in Free Open-Web Engine',
      fetchImpl: groundingFetchImpl
    });
  }

  const allImages = [
    primaryImage,
    ...(Array.isArray(extraImages) ? extraImages.slice(0, 4) : [])
  ].filter((img) => img && img.buffer);

  if (allImages.length === 0) {
    throw new Error('No image buffer provided for visual analysis.');
  }

  // Load any general past user training lessons before Pass 1
  const initialLessons = await retrieveRelevantTrainingMemory({
    textSnippets: contextMetadata?.hints ? Object.values(contextMetadata.hints).filter(Boolean) : []
  }, 4, trainingStorePath);
  const initialLessonsBlock = formatTrainingLessonsForPrompt(initialLessons);

  // Stage 1: Multi-frame Forensic Pass 1 (auto-falls back to Free Open-Web Engine on quota/429/billing/auth errors!)
  const pass1BasePrompt = buildUserContextPrompt(contextMetadata, allImages.length);
  const pass1Prompt = initialLessonsBlock
    ? `${pass1BasePrompt}\n\n${initialLessonsBlock}`
    : pass1BasePrompt;

  let pass1Call;
  try {
    pass1Call = await callVisionModel({
      images: allImages,
      systemPrompt: VISION_SYSTEM_PROMPT,
      userPrompt: pass1Prompt,
      config,
      thinkingBudget: analysisDepth === 'fast' ? 256 : 768,
      fetchImpl
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/429|401|403|404|503|quota|billing|rate|api key|not found|exhausted|timeout|fetch/i.test(msg)) {
      return runFreeOpenWebLocator({
        filename,
        contextMetadata,
        ocrText: ocrText || contextMetadata?.localVisual?.ocrText || '',
        trainingStorePath,
        passiveKnowledgePath,
        fallbackReason: `Cloud AI unavailable (${msg.slice(0, 80)})`,
        fetchImpl: groundingFetchImpl
      });
    }
    throw err;
  }

  const pass1Parsed = parseVisionResponse(pass1Call.rawText);

  // Retrieve collective user-trained corrections AND passively learned street-level profiles!
  const [targetedLessons, passiveProfiles] = await Promise.all([
    retrieveRelevantTrainingMemory({
      brands: (pass1Parsed.matchedBrands || []).map((b) => b.name),
      countryCode: pass1Parsed.candidates[0]?.countryCode || null,
      textSnippets: pass1Parsed.languageAndText?.detectedText || [],
      summary: pass1Parsed.summary || ''
    }, 5, trainingStorePath),
    retrieveRelevantPassiveKnowledge({
      brands: (pass1Parsed.matchedBrands || []).map((b) => b.name),
      countryCode: pass1Parsed.candidates[0]?.countryCode || null,
      textSnippets: pass1Parsed.languageAndText?.detectedText || [],
      lat: pass1Parsed.candidates[0]?.lat ?? null,
      lon: pass1Parsed.candidates[0]?.lon ?? null
    }, 4, passiveKnowledgePath)
  ]);
  const targetedLessonsBlock = formatTrainingLessonsForPrompt(targetedLessons);
  const passiveKnowledgeBlock = formatPassiveKnowledgeForPrompt(passiveProfiles);

  // Stage 2: Run Ground-Truth Pinpointing + Live Web Research (Wikipedia, Similar Locations, OSM Context, Wikimedia Ref Photo) IN PARALLEL
  const [groundedStage, webResearch] = await Promise.all([
    groundVisionCandidates(
      pass1Parsed.candidates,
      groundingFetchImpl,
      pass1Parsed.matchedBrands
    ),
    runWebResearchForCandidates({
      candidates: pass1Parsed.candidates,
      matchedBrands: pass1Parsed.matchedBrands,
      webSearchQueries: pass1Parsed.webSearchQueries,
      fetchImpl: groundingFetchImpl
    })
  ]);

  let finalResult = {
    ...pass1Parsed,
    candidates: refreshCandidateMetrics(groundedStage.candidates)
  };
  let passesRun = 1;
  let finalModel = pass1Call.usedModel;

  const topCand = finalResult.candidates[0];
  const topConf = topCand?.confidence ?? 0;
  const topIsChainStore = Boolean(topCand && (isGenericChainCandidate(topCand) || (pass1Parsed.matchedBrands || []).length > 0));

  // Smart Fast-Skip: ONLY skip Pass 2 for a non-chain, uniquely named venue that OSM locked within <=40m!
  // Always run Pass 2 verification when a multi-branch store/chain is present OR web research found surrounding context/reference photos/similar locations!
  const alreadyUnambiguouslyLocked = Boolean(
    !topIsChainStore
    && topCand?.grounding?.verified
    && (topCand.groundingScore || 0) >= 11
    && (topCand.grounding.snappedDistanceKm ?? 1) <= 0.04
    && topConf >= 0.92
    && webResearch.referencePhotos.length === 0
  );

  const hasWebEvidenceToVerify = groundedStage.allHits.length > 0
    || webResearch.similarLocations.length > 0
    || webResearch.wikipediaSnippets.length > 0
    || webResearch.nearbyContexts.length > 0
    || webResearch.referencePhotos.length > 0;

  const shouldRunPass2 = analysisDepth !== 'fast'
    && !alreadyUnambiguouslyLocked
    && (hasWebEvidenceToVerify || topIsChainStore || (finalResult.candidates.length > 0 && topConf < 0.85));

  if (shouldRunPass2) {
    try {
      const hitLines = groundedStage.allHits.slice(0, 6).map((h, i) => (
        `[${i + 1}] ${h.source}: "${h.formattedLabel}" -> lat=${h.lat}, lon=${h.lon} (house=${h.housenumber || 'n/a'}, street=${h.street || 'n/a'}, country=${h.countryCode || 'n/a'}, dist=${h.distKm ?? '?'}km)`
      ));

      const similarLines = webResearch.similarLocations.slice(0, 6).map((s, i) => (
        `[S${i + 1}] "${s.formattedLabel}" -> lat=${s.lat}, lon=${s.lon} (dist=${s.distKm ?? '?'}km)`
      ));

      const contextLines = webResearch.nearbyContexts.map((ctx) => (
        `Around Candidate #${ctx.rank} ("${ctx.placeName}"): Streets=[${ctx.nearbyStreets.join(', ') || 'none'}]; Stations=[${ctx.nearbyStations.join(', ') || 'none'}]; Neighboring Shops=[${ctx.nearbyShops.join(', ') || 'none'}]`
      ));

      const wikiLines = webResearch.wikipediaSnippets.slice(0, 4).map((w, i) => (
        `[W${i + 1}] ${w.title}: "${w.snippet}"`
      ));

      const userFramesForPass2 = allImages.slice(0, 2);
      const refPhoto = webResearch.referencePhotos[0] || null;
      const pass2Images = refPhoto?.buffer
        ? [...userFramesForPass2, { buffer: refPhoto.buffer, mimeType: refPhoto.mimeType || 'image/jpeg' }]
        : userFramesForPass2;

      const verifyPrompt = [
        'PASS 1 INITIAL HYPOTHESIS:',
        JSON.stringify({
          summary: pass1Parsed.summary,
          detectedBrands: pass1Parsed.matchedBrands?.map((b) => b.name) || [],
          detectedText: pass1Parsed.languageAndText?.detectedText || [],
          candidates: pass1Parsed.candidates.map((c) => ({
            rank: c.rank,
            precisionTier: c.precisionTier,
            placeName: c.placeName,
            generalArea: c.generalArea,
            streetAddress: c.streetAddress,
            city: c.city,
            country: c.country,
            countryCode: c.countryCode,
            lat: c.lat,
            lon: c.lon,
            radiusKm: c.radiusKm,
            confidence: c.confidence
          }))
        }),
        refPhoto?.buffer
          ? `VISUAL COMPARISON IMAGE NOTE: The first ${userFramesForPass2.length} image(s) are the USER'S PHOTO. The FINAL image is a REAL Wikimedia Commons street-level reference photo titled "${refPhoto.title}" taken at (${refPhoto.lat}, ${refPhoto.lon}), ${refPhoto.distMeters}m from Candidate #1. Visually compare the building facade, roof, signage, and surroundings — if they DO NOT match, reject Candidate #1!`
          : null,
        contextLines.length > 0
          ? `REAL-WORLD OPENSTREETMAP SURROUNDINGS (FACT-CHECK AGAINST PHOTO!):\n${contextLines.join('\n')}`
          : null,
        hitLines.length > 0
          ? `OPENSTREETMAP / WIKIPEDIA EXACT CANDIDATE RECORDS:\n${hitLines.join('\n')}`
          : null,
        similarLines.length > 0
          ? `SIMILAR LOCATIONS / OTHER BRANCHES FOUND IN THE REGION:\n${similarLines.join('\n')}`
          : null,
        wikiLines.length > 0
          ? `WIKIPEDIA WEB SEARCH SNIPPETS:\n${wikiLines.join('\n')}`
          : null,
        targetedLessonsBlock || null,
        passiveKnowledgeBlock || null,
        'Re-inspect the user photo carefully against ALL real-world web/OSM evidence, passive street-level profiles, and shared collective user-trained lessons above. Reject any wrong famous branch (like Greenwich when surroundings do not match!), switch to a verified matching branch if proven, OR if uncertain return 3-5 DIFFERENT plausible locations (rank 1 = honest General Area or top candidate, ranks 2-5 = distinct alternative places). Return complete final strict JSON.'
      ].filter(Boolean).join('\n\n');

      const pass2Call = await callVisionModel({
        images: pass2Images,
        systemPrompt: VERIFICATION_SYSTEM_PROMPT,
        userPrompt: verifyPrompt,
        config,
        thinkingBudget: 512,
        fetchImpl
      });

      const pass2Parsed = parseVisionResponse(pass2Call.rawText);
      if (pass2Parsed.candidates.length > 0) {
        const mergedBrands = matchDetectedBrands({
          ...pass2Parsed,
          detectedBrands: [...(pass1Parsed.detectedBrands || []), ...(pass2Parsed.detectedBrands || [])]
        });
        const regrounded = await groundVisionCandidates(pass2Parsed.candidates, groundingFetchImpl, mergedBrands);
        const snappedCandidates = regrounded.candidates.map((cand) => {
          if (cand.grounding?.verified || isGenericChainCandidate(cand) || typeof cand.lat !== 'number' || typeof cand.lon !== 'number') {
            return cand;
          }
          const nearHit = groundedStage.allHits.find(
            (h) => haversineKm(cand.lat, cand.lon, h.lat, h.lon) <= 0.15
          );
          return nearHit ? applyGroundingSnap(cand, nearHit) : cand;
        });

        finalResult = {
          summary: pass2Parsed.summary || pass1Parsed.summary,
          webSearchQueries: pass2Parsed.webSearchQueries?.length ? pass2Parsed.webSearchQueries : pass1Parsed.webSearchQueries,
          detectedBrands: pass2Parsed.detectedBrands?.length ? pass2Parsed.detectedBrands : pass1Parsed.detectedBrands,
          matchedBrands: mergedBrands,
          deductionChain: pass2Parsed.deductionChain || pass1Parsed.deductionChain,
          sunAndAstronomy: pass2Parsed.sunAndAstronomy || pass1Parsed.sunAndAstronomy,
          architecture: pass2Parsed.architecture || pass1Parsed.architecture,
          indoorForensics: pass2Parsed.indoorForensics || pass1Parsed.indoorForensics,
          infrastructure: pass2Parsed.infrastructure || pass1Parsed.infrastructure,
          languageAndText: pass2Parsed.languageAndText || pass1Parsed.languageAndText,
          natureAndTerrain: pass2Parsed.natureAndTerrain || pass1Parsed.natureAndTerrain,
          landmarks: pass2Parsed.landmarks || pass1Parsed.landmarks,
          clues: pass2Parsed.clues?.length ? pass2Parsed.clues : pass1Parsed.clues,
          candidates: refreshCandidateMetrics(snappedCandidates)
        };
        passesRun = 2;
        finalModel = pass2Call.usedModel;
      }
    } catch {
      // Gracefully keep Pass 1 + Stage 2 grounded result if Pass 2 times out or hits rate limits
    }
  }

  // Apply collective cross-user training boosts/penalties + guarantee diverse alternatives!
  finalResult.candidates = applyCollectiveMemoryAdjustment(
    finalResult.candidates,
    targetedLessons,
    finalResult.matchedBrands || pass1Parsed.matchedBrands || []
  );
  finalResult.candidates = ensureDiverseAlternatives(finalResult.candidates, webResearch.similarLocations);

  const anyGrounded = finalResult.candidates.some((c) => c.grounding?.verified);
  const publicRefPhotos = (webResearch.referencePhotos || []).map(({ buffer: _drop, ...meta }) => meta);

  return {
    provider: config.provider,
    providerLabel: config.label,
    model: finalModel,
    pipeline: {
      passes: passesRun,
      framesAnalyzed: allImages.length,
      grounded: anyGrounded,
      groundingCandidatesChecked: groundedStage.allHits.length,
      webSimilarCount: webResearch.similarLocations.length,
      wikimediaRefChecked: publicRefPhotos.length,
      trainingLessonsApplied: targetedLessons.length,
      passiveProfilesApplied: passiveProfiles.length,
      collectiveTrainingActive: true,
      durationMs: Date.now() - startedAt
    },
    webResearch: {
      queriesRun: webResearch.queriesRun,
      similarLocations: webResearch.similarLocations,
      wikipediaSnippets: webResearch.wikipediaSnippets,
      nearbyContexts: webResearch.nearbyContexts,
      referencePhotos: publicRefPhotos
    },
    ...finalResult
  };
}

const LIGHT_CHAT_SYSTEM_PROMPT = `You are a fast, sharp OSINT geolocation research partner running on Light Gemini.
You help the user investigate where a photo or video was taken through interactive conversation, deeper clue analysis, and live web/OpenStreetMap research.

Rules:
- Read the user's question/hint carefully (e.g. if they suggest a town like Loughton, ask about a brick style, store logo, road sign, or ask for alternative possibilities).
- Visually inspect the attached photo (if provided) together with the existing forensic report, similar locations, and user-trained memory.
- If you aren't 100% certain of one exact address, ALWAYS suggest 2 to 4 DIFFERENT plausible places/branches where the photo could have been taken, clearly stating how precise each estimate is (e.g., exact storefront vs general town/region).
- Include 1 to 3 targeted "researchQueries" (OpenStreetMap/Wikipedia queries like "Sainsbury's Loughton Old Station Road" or "Sainsbury's Epping Essex") whenever looking up real branches/streets on the web would help answer the user!

Return STRICT JSON only:
{
  "reply": "Clear, helpful conversational answer explaining what you see, what matches or rules out places, and next clues to check.",
  "researchQueries": ["1 to 3 OpenStreetMap/Wikipedia search strings to verify live on the web"],
  "refinedLocations": [
    {
      "placeName": "Specific branch/landmark or General Area name",
      "streetAddress": "string or null",
      "city": "string or null",
      "country": "string or null",
      "countryCode": "2-letter ISO code",
      "lat": 0.0,
      "lon": 0.0,
      "radiusKm": 5,
      "confidence": 0.72,
      "reasoning": "Short reason why this location fits the conversation & photo"
    }
  ]
}`;

/**
 * Interactive Light Gemini (`gemini-3.5-flash-lite`) Deep Research Chat Assistant.
 * Lets the user talk to a fast light Gemini model about the photo and automatically runs
 * live OpenStreetMap Photon + Wikipedia searches on any mentioned or proposed places!
 */
export async function chatResearchWithLightGemini({
  message,
  history = [],
  photoImage = null,
  photoAnalysis = null,
  overrideConfig = {},
  trainingStorePath = null,
  passiveKnowledgePath = null,
  fetchImpl = fetch,
  groundingFetchImpl = fetch
}) {
  const startedAt = Date.now();
  const userMsg = String(message || '').trim();
  if (!userMsg) throw new Error('Please enter a message or question.');

  // Prefer Light Gemini (`gemini-3.5-flash-lite`) when configured, OR seamlessly run Free Open-Web Chat with zero subscription!
  const explicitFree = String(overrideConfig?.provider || '').trim().toLowerCase() === 'free';
  const baseConfig = explicitFree ? null : detectConfiguredProvider(overrideConfig);
  if (explicitFree || !baseConfig) {
    return runFreeOpenWebChat({
      message: userMsg,
      photoAnalysis,
      trainingStorePath,
      passiveKnowledgePath,
      fallbackReason: explicitFree ? null : 'No paid AI key set — running Free Open-Web Chat',
      fetchImpl: groundingFetchImpl
    });
  }
  const lightConfig = baseConfig.provider === 'gemini'
    ? { ...baseConfig, model: overrideConfig?.lightModel || LIGHT_GEMINI_MODEL }
    : baseConfig;

  const [relevantLessons, passiveProfiles] = await Promise.all([
    retrieveRelevantTrainingMemory({
      brands: (photoAnalysis?.matchedBrands || []).map((b) => b.name),
      countryCode: photoAnalysis?.candidates?.[0]?.countryCode || null,
      textSnippets: [userMsg, ...(photoAnalysis?.languageAndText?.detectedText || [])],
      summary: photoAnalysis?.summary || ''
    }, 5, trainingStorePath),
    retrieveRelevantPassiveKnowledge({
      brands: (photoAnalysis?.matchedBrands || []).map((b) => b.name),
      countryCode: photoAnalysis?.candidates?.[0]?.countryCode || null,
      textSnippets: [userMsg, ...(photoAnalysis?.languageAndText?.detectedText || [])],
      lat: photoAnalysis?.candidates?.[0]?.lat ?? null,
      lon: photoAnalysis?.candidates?.[0]?.lon ?? null
    }, 3, passiveKnowledgePath)
  ]);

  const historyLines = (Array.isArray(history) ? history.slice(-6) : [])
    .map((turn) => `${turn.role === 'assistant' ? 'ASSISTANT' : 'USER'}: ${String(turn.text || '').slice(0, 400)}`);

  const contextLines = [
    photoAnalysis ? `CURRENT PHOTO FORENSIC SUMMARY:\n${JSON.stringify({
      summary: photoAnalysis.summary,
      brands: (photoAnalysis.matchedBrands || []).map((b) => b.name),
      detectedText: photoAnalysis.languageAndText?.detectedText || [],
      architecture: photoAnalysis.architecture,
      candidates: (photoAnalysis.candidates || []).slice(0, 5).map((c) => ({
        placeName: c.placeName,
        streetAddress: c.streetAddress,
        city: c.city,
        country: c.country,
        precisionPct: c.precisionPct,
        confidencePct: c.confidencePct
      })),
      similarLocations: (photoAnalysis.webResearch?.similarLocations || []).slice(0, 5).map((s) => s.formattedLabel)
    })}` : null,
    formatTrainingLessonsForPrompt(relevantLessons) || null,
    formatPassiveKnowledgeForPrompt(passiveProfiles) || null,
    historyLines.length > 0 ? `CONVERSATION HISTORY:\n${historyLines.join('\n')}` : null,
    `USER QUESTION / CLUE:\n${userMsg}`
  ].filter(Boolean).join('\n\n');

  const images = photoImage?.buffer ? [photoImage] : [];
  let callRes;
  try {
    callRes = await callVisionModel({
      images,
      systemPrompt: LIGHT_CHAT_SYSTEM_PROMPT,
      userPrompt: contextLines,
      config: lightConfig,
      thinkingBudget: 256,
      fetchImpl
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/429|401|403|404|503|quota|billing|rate|api key|not found|exhausted|timeout|fetch/i.test(msg)) {
      return runFreeOpenWebChat({
        message: userMsg,
        photoAnalysis,
        trainingStorePath,
        passiveKnowledgePath,
        fallbackReason: `Cloud AI unavailable (${msg.slice(0, 80)})`,
        fetchImpl: groundingFetchImpl
      });
    }
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(stripJsonFences(callRes.rawText));
  } catch {
    parsed = { reply: String(callRes.rawText || '').trim(), researchQueries: [], refinedLocations: [] };
  }

  const queries = Array.isArray(parsed.researchQueries)
    ? parsed.researchQueries.filter((q) => typeof q === 'string' && q.trim().length >= 3).slice(0, 3)
    : [];

  // Run live OpenStreetMap Photon + Wikipedia lookups for the research queries in parallel!
  const biasCand = photoAnalysis?.candidates?.[0];
  const [photonBatches, wikiBatches] = await Promise.all([
    Promise.all(queries.map((q) => queryPhoton(q, biasCand?.lat ?? null, biasCand?.lon ?? null, groundingFetchImpl))),
    Promise.all(queries.slice(0, 2).map((q) => searchWikipediaSnippets(q, groundingFetchImpl)))
  ]);

  const webHits = [];
  const seenWeb = new Set();
  for (const batch of photonBatches) {
    for (const h of batch.slice(0, 3)) {
      const k = `${h.lat.toFixed(4)},${h.lon.toFixed(4)}:${(h.name || '').toLowerCase()}`;
      if (seenWeb.has(k)) continue;
      seenWeb.add(k);
      webHits.push({
        type: 'osm',
        title: h.name || h.street || 'OpenStreetMap Place',
        subtitle: h.formattedLabel,
        lat: h.lat,
        lon: h.lon,
        countryCode: h.countryCode
      });
    }
  }
  for (const batch of wikiBatches) {
    for (const w of batch.slice(0, 2)) {
      webHits.push({
        type: 'wikipedia',
        title: w.title,
        subtitle: w.snippet,
        url: w.url
      });
    }
  }

  // Normalize refined locations + enrich with exact Photon coordinates where matched
  const rawRefined = Array.isArray(parsed.refinedLocations) ? parsed.refinedLocations : [];
  const normalizedRefined = rawRefined
    .map((c, idx) => normalizeCandidate(c, idx))
    .filter((c) => c.lat !== null && c.lon !== null)
    .slice(0, 5);

  const groundedRefined = normalizedRefined.length > 0
    ? (await groundVisionCandidates(normalizedRefined, groundingFetchImpl, photoAnalysis?.matchedBrands || [])).candidates
    : [];

  // Also include top OSM hits as clickable suggestedLocations if model didn't return coords yet
  const suggestedLocations = refreshCandidateMetrics(groundedRefined);
  for (const h of webHits.filter((w) => w.type === 'osm').slice(0, 4)) {
    if (suggestedLocations.length >= 5) break;
    const dup = suggestedLocations.some((s) => haversineKm(s.lat, s.lon, h.lat, h.lon) < 0.35);
    if (dup) continue;
    suggestedLocations.push(normalizeCandidate({
      rank: suggestedLocations.length + 1,
      precisionTier: 'street_or_intersection',
      placeName: h.title,
      generalArea: h.subtitle,
      countryCode: h.countryCode,
      lat: h.lat,
      lon: h.lon,
      radiusKm: 0.25,
      confidence: 0.7,
      reasoning: `Found live on OpenStreetMap during Light Gemini research (${h.subtitle}).`
    }, suggestedLocations.length));
  }

  return {
    model: callRes.usedModel,
    reply: typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : 'I reviewed the photo and searched OpenStreetMap/Wikipedia for matching locations below.',
    researchQueries: queries,
    suggestedLocations: refreshCandidateMetrics(suggestedLocations),
    webHits: webHits.slice(0, 8),
    durationMs: Date.now() - startedAt
  };
}

export async function testVisionConnection(overrideConfig = {}, fetchImpl = fetch) {
  if (String(overrideConfig?.provider || '').trim().toLowerCase() === 'free') {
    return {
      ok: true,
      provider: 'free',
      model: 'open-web-forensics-free',
      message: 'Free Open-Web Engine ready ($0 forever — zero API key or subscription required).'
    };
  }
  const config = detectConfiguredProvider(overrideConfig);
  if (!config) {
    return { ok: false, error: 'No API key configured (Free Open-Web Mode still works automatically with zero subscription!).' };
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
