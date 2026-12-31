import { matchDetectedBrands, computePrecisionMetrics } from './brand-intelligence.js';
import { deduceLocationFromClues } from './clue-deducer.js';
import { queryPhoton, groundVisionCandidates } from './grounding.js';
import { searchWikipediaSnippets } from './web-research.js';
import { retrieveRelevantTrainingMemory } from './training-store.js';
import { retrieveRelevantPassiveKnowledge, buildGoogleStreetViewUrl } from './passive-learner.js';
import { countryCodeToFlag } from './geocoder.js';
import { buildCoordinateDetails } from './extractor.js';
import { haversineKm } from './astronomy.js';

const UK_POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/gi;
const UK_OUTWARD_RE = /\b((?:IG|SE|SW|NW|NE|EC|WC|E|W|N|S|RM|EN|HA|UB|TW|KT|SM|CR|BR|DA|CM|SS|CO|CB|AL|WD|HP|SL|RG|GU|RH|TN|ME|CT|BN|PO|SO|BH|SP|SN|OX|MK|LU|SG|PE|NR|IP|LN|NG|DE|LE|CV|NN|B|DY|WS|WV|ST|TF|WR|HR|GL|BS|BA|TA|EX|PL|TQ|TR|CF|NP|SA|SY|LL|CH|CW|WA|WN|BL|OL|SK|M|L|PR|FY|BB|LA|CA|DL|TS|DH|SR|NE|TD|EH|KY|FK|G|PA|KA|ML|DG|AB|DD|PH|IV|KW|HS|ZE|BT)\d{1,2}[A-Z]?)\b/g;

const TEXT_TO_CLUE_RULES = [
  { re: /yellow\s+(rear\s+)?plate|uk\s+plate/i, id: 'plate_uk_yellow_rear' },
  { re: /left[\s-]hand|drive\s+left|driving\s+on\s+the\s+left/i, id: 'drive_left' },
  { re: /right[\s-]hand|drive\s+right|driving\s+on\s+the\s+right/i, id: 'drive_right' },
  { re: /victorian|red\s+brick|london\s+stock|brick\s+terrace/i, id: 'brick_uk_victorian' },
  { re: /sash\s+window/i, id: 'window_sash_cord' },
  { re: /tilt[\s-]and[\s-]turn|dreh[\s-]kipp/i, id: 'window_tilt_turn' },
  { re: /type\s*g|3[\s-]pin|uk\s+plug|uk\s+socket|pull[\s-]?cord/i, id: 'plug_type_g_uk' },
  { re: /schuko|eu\s+plug|type\s*[cf]\s+plug/i, id: 'plug_type_cf_eu' },
  { re: /sun\s+(in\s+the\s+)?north|shadow\s+(points?\s+)?south|southern\s+hemisphere/i, id: 'sun_north' },
  { re: /sun\s+(in\s+the\s+)?south|shadow\s+(points?\s+)?north|northern\s+hemisphere/i, id: 'sun_south' },
  { re: /sainsbury|tesco|asda|morrisons|waitrose|greggs|boots|royal\s+mail|tfl|underground/i, id: 'signs_uk_transport' },
  { re: /japanese|hiragana|katakana|tokyo|osaka/i, id: 'script_japanese' },
  { re: /korean|hangul|seoul/i, id: 'script_korean' },
  { re: /cyrillic|russian|moscow/i, id: 'script_cyrillic' },
  { re: /eucalyptus|outback|red\s+soil/i, id: 'veg_eucalyptus' }
];

function extractPostcodes(text) {
  const found = new Set();
  const str = String(text || '');
  for (const m of str.matchAll(UK_POSTCODE_RE)) {
    found.add(m[1].toUpperCase().replace(/\s+/, ' '));
  }
  for (const m of str.matchAll(UK_OUTWARD_RE)) {
    found.add(m[1].toUpperCase());
  }
  return [...found].slice(0, 4);
}

function inferClueIdsFromText(text) {
  const ids = new Set();
  const str = String(text || '');
  for (const rule of TEXT_TO_CLUE_RULES) {
    if (rule.re.test(str)) ids.add(rule.id);
  }
  return [...ids];
}

function extractFilenameHints(filename = '') {
  const base = String(filename || '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\b(img|dsc|pxl|vid|mov|screenshot|photo|image|whatsapp|snapchat|tiktok|frame\d*|\d{6,})\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base.length >= 3 ? base : '';
}

function buildSearchQueries({ textCorpus, matchedBrands, postcodes, filenameHint }) {
  const queries = [];
  const seen = new Set();
  const add = (q) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (clean.length < 3) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(clean);
  };

  for (const pc of postcodes) {
    if (matchedBrands[0]) add(`${matchedBrands[0].name} ${pc}`);
    add(pc);
  }

  if (filenameHint && /[a-z]{3,}/i.test(filenameHint)) {
    add(filenameHint);
  }

  // Pull clean street / town / brand phrases from user text or OCR
  const cleaned = String(textCorpus || '')
    .replace(/[^\p{L}\p{N}\s,'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 4 && cleaned.length <= 90) {
    add(cleaned);
  } else if (cleaned.length > 90) {
    // Extract capitalized place/brand tokens for clean OpenStreetMap Photon query
    const properTokens = cleaned.match(/\b[A-Z][a-zA-Z']{2,}(?:\s+[A-Z][a-zA-Z']{2,}){0,3}\b/g) || [];
    const filtered = properTokens.filter((t) => !/^(How|What|Where|Could|Check|Search|Find|Give|Tell|The|This|That|User|Please|Compare|Manually|Possible)$/i.test(t));
    if (filtered.length > 0) {
      add(filtered.slice(0, 3).join(' '));
    }
  }

  if (matchedBrands.length > 0 && queries.length < 3) {
    add(`${matchedBrands[0].name} ${matchedBrands[0].footprint.split(',')[0]}`);
  }

  return queries.slice(0, 3);
}

function toCandidate({
  rank = 1,
  precisionTier = 'city',
  placeName,
  generalArea = null,
  streetAddress = null,
  city = null,
  country = null,
  countryCode = null,
  lat,
  lon,
  radiusKm = 10,
  confidence = 0.6,
  reasoning = '',
  verified = false,
  source = 'OpenStreetMap (Free Engine)',
  collectiveTrained = false
}) {
  const cc = countryCode ? String(countryCode).toUpperCase().slice(0, 2) : null;
  const metrics = computePrecisionMetrics(radiusKm, precisionTier, verified);
  return {
    rank,
    precisionTier,
    placeName,
    generalArea: generalArea || [city, country].filter(Boolean).join(', ') || placeName,
    streetAddress,
    city,
    region: null,
    country,
    countryCode: cc,
    flag: cc ? countryCodeToFlag(cc) : '',
    lat: Number(Number(lat).toFixed(6)),
    lon: Number(Number(lon).toFixed(6)),
    coordinates: buildCoordinateDetails(Number(lat), Number(lon)),
    streetViewUrl: buildGoogleStreetViewUrl(Number(lat), Number(lon)),
    radiusKm,
    confidence: Number(confidence.toFixed(2)),
    confidencePct: Math.round(confidence * 100),
    ...metrics,
    reasoning,
    collectiveTrained,
    grounding: verified ? { verified: true, source, matchedAddress: generalArea || placeName } : null
  };
}

/**
 * 100% FREE, Zero-Subscription Photo & Media Forensic Geolocation Engine.
 * Works with ZERO API keys by combining:
 *   - Filename / Metadata / Timezone / Free Client OCR text hints
 *   - UK & Global Store Brand Intelligence
 *   - 57-Clue Offline OSINT Deduction
 *   - Shared Collective Community Training Brain
 *   - Passively Learned Street-Level & Architectural Profiles
 *   - Live OpenStreetMap Photon + Overpass + Wikipedia lookups
 */
export async function runFreeOpenWebLocator({
  filename = 'photo.jpg',
  contextMetadata = {},
  ocrText = '',
  manualNotes = '',
  trainingStorePath = null,
  passiveKnowledgePath = null,
  fallbackReason = null,
  fetchImpl = fetch
} = {}) {
  const startedAt = Date.now();
  const filenameHint = extractFilenameHints(filename);
  const hintsObj = contextMetadata?.hints || {};
  const textParts = [
    ocrText,
    manualNotes,
    filenameHint,
    ...Object.values(hintsObj).filter((v) => typeof v === 'string')
  ].filter(Boolean);
  const textCorpus = textParts.join(' · ');

  const matchedBrands = matchDetectedBrands({
    summary: textCorpus,
    languageAndText: { detectedText: textParts, brandsOrDomains: textParts }
  });
  const postcodes = extractPostcodes(textCorpus);
  const inferredClues = inferClueIdsFromText(textCorpus);
  const offlineMatches = inferredClues.length > 0 ? deduceLocationFromClues(inferredClues) : [];
  const topOffline = offlineMatches[0] || null;

  const [collectiveLessons, passiveProfiles] = await Promise.all([
    retrieveRelevantTrainingMemory({
      brands: matchedBrands.map((b) => b.name),
      countryCode: topOffline?.countryCode || null,
      textSnippets: textParts,
      summary: textCorpus
    }, 5, trainingStorePath),
    retrieveRelevantPassiveKnowledge({
      brands: matchedBrands.map((b) => b.name),
      countryCode: topOffline?.countryCode || null,
      textSnippets: textParts
    }, 4, passiveKnowledgePath)
  ]);

  const queries = buildSearchQueries({ textCorpus, matchedBrands, postcodes, filenameHint });
  const [photonBatches, wikiBatches] = await Promise.all([
    Promise.all(queries.map((q) => queryPhoton(q, topOffline?.lat ?? null, topOffline?.lon ?? null, fetchImpl))),
    Promise.all(queries.slice(0, 2).map((q) => searchWikipediaSnippets(q, fetchImpl)))
  ]);

  const candidates = [];
  const isDistinct = (lat, lon) => candidates.every((c) => haversineKm(c.lat, c.lon, lat, lon) >= 0.4);

  // 1. Prioritize collectively trained matches if they share brand/text overlap
  for (const lesson of collectiveLessons) {
    if (candidates.length >= 2) break;
    if (typeof lesson.actualLat !== 'number' || typeof lesson.actualLon !== 'number') continue;
    const sharesBrand = matchedBrands.some((b) => (lesson.brands || []).some((lb) => lb.toLowerCase() === b.name.toLowerCase()));
    const mentionsPlace = lesson.actualPlace && textCorpus.toLowerCase().includes(lesson.actualPlace.split(',')[0].trim().toLowerCase());
    if (!sharesBrand && !mentionsPlace) continue;
    if (!isDistinct(lesson.actualLat, lesson.actualLon)) continue;

    candidates.push(toCandidate({
      rank: candidates.length + 1,
      precisionTier: 'exact_poi_or_address',
      placeName: lesson.actualPlace || lesson.predictedPlace,
      countryCode: lesson.actualCountryCode || lesson.predictedCountryCode,
      lat: lesson.actualLat,
      lon: lesson.actualLon,
      radiusKm: 0.25,
      confidence: Math.min(0.84, 0.66 + (lesson.consensusCount || 1) * 0.04),
      reasoning: `Matched from Shared Collective Community Brain (${lesson.consensusCount || 1} user report${(lesson.consensusCount || 1) === 1 ? '' : 's'})${lesson.userNote ? `: ${lesson.userNote}` : '.'}`,
      collectiveTrained: true
    }));
  }

  // 2. Live OpenStreetMap Photon hits from OCR / postcodes / brands / filename clues
  const similarLocations = [];
  for (const batch of photonBatches) {
    for (const h of batch.slice(0, 4)) {
      if (typeof h.lat !== 'number' || typeof h.lon !== 'number') continue;
      similarLocations.push({
        name: h.name || h.street || h.city || 'OpenStreetMap Place',
        formattedLabel: h.formattedLabel,
        street: h.street || null,
        city: h.city || null,
        country: h.country || null,
        countryCode: h.countryCode || null,
        lat: h.lat,
        lon: h.lon
      });
      if (candidates.length < 5 && isDistinct(h.lat, h.lon)) {
        const hasStreetOrPostcode = Boolean(h.street || h.postcode || postcodes.length > 0);
        candidates.push(toCandidate({
          rank: candidates.length + 1,
          precisionTier: hasStreetOrPostcode ? 'street_or_intersection' : 'city',
          placeName: h.name || h.street || h.city || h.formattedLabel,
          generalArea: h.formattedLabel,
          streetAddress: [h.housenumber, h.street].filter(Boolean).join(' ') || null,
          city: h.city || null,
          country: h.country || null,
          countryCode: h.countryCode || null,
          lat: h.lat,
          lon: h.lon,
          radiusKm: hasStreetOrPostcode ? 0.35 : 8,
          confidence: postcodes.length > 0 ? 0.82 : (hasStreetOrPostcode ? 0.68 : 0.54),
          reasoning: `Matched live on OpenStreetMap via Free Open-Web Engine (zero subscription required).`,
          verified: postcodes.length > 0 && Boolean(h.street || h.postcode)
        }));
      }
    }
  }

  // 3. Passively learned street profiles
  for (const prof of passiveProfiles) {
    if (candidates.length >= 5) break;
    if (typeof prof.lat !== 'number' || typeof prof.lon !== 'number') continue;
    if (!isDistinct(prof.lat, prof.lon)) continue;
    candidates.push(toCandidate({
      rank: candidates.length + 1,
      precisionTier: 'street_or_intersection',
      placeName: prof.placeName,
      generalArea: [prof.city, prof.country].filter(Boolean).join(', ') || prof.placeName,
      streetAddress: prof.streets?.[0] || null,
      city: prof.city || null,
      country: prof.country || null,
      countryCode: prof.countryCode || null,
      lat: prof.lat,
      lon: prof.lon,
      radiusKm: 0.4,
      confidence: 0.62,
      reasoning: `Matched passively learned street profile (${(prof.streets || []).slice(0, 2).join(', ') || prof.placeName}).`
    }));
  }

  // 4. Offline 57-clue regional estimate if still < 2 candidates
  for (const om of offlineMatches.slice(0, 3)) {
    if (candidates.length >= 5) break;
    if (!isDistinct(om.lat, om.lon)) continue;
    candidates.push(toCandidate({
      rank: candidates.length + 1,
      precisionTier: 'country',
      placeName: `${om.country} (General Area)`,
      generalArea: `${om.country} (Offline Clue Deduction)`,
      country: om.country,
      countryCode: om.countryCode,
      lat: om.lat,
      lon: om.lon,
      radiusKm: om.radiusKm || 300,
      confidence: Math.min(0.75, (om.confidence || 50) / 100),
      reasoning: `Deduced offline from ${om.matchedClues.length} matching visual clues (no AI subscription needed).`
    }));
  }

  // 5. Store-brand country general area fallback (e.g. UK-only brand spotted -> General UK area)
  if (candidates.length === 0 && matchedBrands.length > 0) {
    const b = matchedBrands[0];
    const isUk = /united kingdom|\buk\b|england|scotland/i.test(b.footprint || '');
    const isIe = /ireland/i.test(b.footprint || '') && !isUk;
    if (isUk || isIe) {
      candidates.push(toCandidate({
        rank: 1,
        precisionTier: 'country',
        placeName: isIe ? 'Republic of Ireland (General Area)' : 'United Kingdom (General Area)',
        generalArea: b.footprint,
        country: isIe ? 'Ireland' : 'United Kingdom',
        countryCode: isIe ? 'IE' : 'GB',
        lat: isIe ? 53.35 : 52.8,
        lon: isIe ? -7.7 : -1.5,
        radiusKm: isIe ? 180 : 320,
        confidence: 0.78,
        reasoning: `Detected ${b.name} (${b.footprint}) via Free Store Brand Intelligence. Add street signs or use the Clue Guide to narrow down the exact branch!`
      }));
    }
  }

  const wikiSnippets = wikiBatches.flat().slice(0, 4);
  const summary = candidates.length > 0
    ? `Free Open-Web Engine ($0 — no AI subscription) analyzed ${matchedBrands.length} store brand(s), ${postcodes.length} postcode(s), ${collectiveLessons.length} community lesson(s), and live OpenStreetMap data to produce ${candidates.length} candidate location${candidates.length === 1 ? '' : 's'}.${fallbackReason ? ` (Automatic free fallback active: ${fallbackReason})` : ''}`
    : `Free Open-Web Engine ($0 — no AI subscription) ran cleanly, but this image has no GPS metadata or readable text signs yet. Open the Clue Guide & Lab or type what you see in the photo into Chat to pinpoint it for free!${fallbackReason ? ` (${fallbackReason})` : ''}`;

  return {
    provider: 'free',
    providerLabel: 'Free Open-Web Engine ($0 — No Subscription)',
    model: 'open-web-forensics-free',
    freeMode: true,
    fallbackReason,
    pipeline: {
      passes: 1,
      framesAnalyzed: 1,
      grounded: candidates.some((c) => c.grounding?.verified),
      groundingCandidatesChecked: similarLocations.length,
      webSimilarCount: similarLocations.length,
      wikimediaRefChecked: 0,
      trainingLessonsApplied: collectiveLessons.length,
      passiveProfilesApplied: passiveProfiles.length,
      collectiveTrainingActive: true,
      durationMs: Date.now() - startedAt
    },
    summary,
    matchedBrands,
    languageAndText: {
      detectedText: textParts.slice(0, 10),
      scripts: [],
      languages: [],
      brandsOrDomains: matchedBrands.map((b) => b.name)
    },
    webResearch: {
      queriesRun: queries,
      similarLocations: similarLocations.slice(0, 8),
      wikipediaSnippets: wikiSnippets,
      nearbyContexts: [],
      referencePhotos: []
    },
    candidates,
    clues: [
      ...matchedBrands.map((b) => ({
        category: 'Brand / Logo',
        observation: `Detected ${b.name}`,
        implication: b.footprint,
        strength: 'high'
      })),
      ...postcodes.map((pc) => ({
        category: 'Postcode',
        observation: `Postcode ${pc}`,
        implication: 'Exact postal district',
        strength: 'high'
      }))
    ]
  };
}

/**
 * 100% FREE, Zero-Subscription Interactive Research Chat!
 * Works anytime with ZERO API keys by searching OpenStreetMap Photon, Wikipedia,
 * UK/Global Brand DB, 57-Clue Deducer, Shared Collective Brain & Passive Street Knowledge.
 */
export async function runFreeOpenWebChat({
  message,
  photoAnalysis = null,
  trainingStorePath = null,
  passiveKnowledgePath = null,
  fallbackReason = null,
  fetchImpl = fetch
} = {}) {
  const startedAt = Date.now();
  const userMsg = String(message || '').trim();
  if (!userMsg) throw new Error('Please enter a message or question.');

  const matchedBrands = matchDetectedBrands({
    summary: `${userMsg} ${photoAnalysis?.summary || ''}`,
    languageAndText: { detectedText: [userMsg] }
  });
  const postcodes = extractPostcodes(userMsg);
  const inferredClues = inferClueIdsFromText(userMsg);
  const offlineMatches = inferredClues.length > 0 ? deduceLocationFromClues(inferredClues) : [];

  const [collectiveLessons, passiveProfiles] = await Promise.all([
    retrieveRelevantTrainingMemory({
      brands: matchedBrands.map((b) => b.name),
      countryCode: offlineMatches[0]?.countryCode || photoAnalysis?.candidates?.[0]?.countryCode || null,
      textSnippets: [userMsg],
      summary: userMsg
    }, 4, trainingStorePath),
    retrieveRelevantPassiveKnowledge({
      brands: matchedBrands.map((b) => b.name),
      countryCode: offlineMatches[0]?.countryCode || photoAnalysis?.candidates?.[0]?.countryCode || null,
      textSnippets: [userMsg]
    }, 3, passiveKnowledgePath)
  ]);

  const isGuideQuestion = /\b(how\s+(do|can|to)|tell\s+.*apart|teach|manual\s+clue|difference\s+between)\b/i.test(userMsg);
  const queries = buildSearchQueries({
    textCorpus: userMsg,
    matchedBrands,
    postcodes,
    filenameHint: ''
  });

  const biasLat = photoAnalysis?.candidates?.[0]?.lat ?? offlineMatches[0]?.lat ?? null;
  const biasLon = photoAnalysis?.candidates?.[0]?.lon ?? offlineMatches[0]?.lon ?? null;

  const [photonBatches, wikiBatches] = await Promise.all([
    Promise.all(queries.map((q) => queryPhoton(q, biasLat, biasLon, fetchImpl))),
    Promise.all(queries.slice(0, 2).map((q) => searchWikipediaSnippets(q, fetchImpl)))
  ]);

  const webHits = [];
  const suggestedLocations = [];
  const seenCoords = new Set();

  for (const batch of photonBatches) {
    for (const h of batch.slice(0, 4)) {
      if (typeof h.lat !== 'number' || typeof h.lon !== 'number') continue;
      const key = `${h.lat.toFixed(3)},${h.lon.toFixed(3)}`;
      if (seenCoords.has(key)) continue;
      seenCoords.add(key);

      webHits.push({
        type: 'osm',
        title: h.name || h.street || h.city || 'OpenStreetMap Place',
        subtitle: h.formattedLabel,
        lat: h.lat,
        lon: h.lon,
        countryCode: h.countryCode
      });

      if (suggestedLocations.length < 5) {
        suggestedLocations.push(toCandidate({
          rank: suggestedLocations.length + 1,
          precisionTier: h.street ? 'street_or_intersection' : 'city',
          placeName: h.name || h.street || h.city || h.formattedLabel,
          generalArea: h.formattedLabel,
          streetAddress: [h.housenumber, h.street].filter(Boolean).join(' ') || null,
          city: h.city || null,
          country: h.country || null,
          countryCode: h.countryCode || null,
          lat: h.lat,
          lon: h.lon,
          radiusKm: h.street ? 0.3 : 5,
          confidence: 0.72,
          reasoning: `Found live on OpenStreetMap via Free Open-Web Research.`
        }));
      }
    }
  }

  for (const lesson of collectiveLessons) {
    if (suggestedLocations.length >= 5) break;
    if (typeof lesson.actualLat !== 'number' || typeof lesson.actualLon !== 'number') continue;
    const key = `${lesson.actualLat.toFixed(3)},${lesson.actualLon.toFixed(3)}`;
    if (seenCoords.has(key)) continue;
    seenCoords.add(key);
    suggestedLocations.push(toCandidate({
      rank: suggestedLocations.length + 1,
      precisionTier: 'exact_poi_or_address',
      placeName: lesson.actualPlace || lesson.predictedPlace,
      countryCode: lesson.actualCountryCode,
      lat: lesson.actualLat,
      lon: lesson.actualLon,
      radiusKm: 0.25,
      confidence: 0.78,
      reasoning: `Shared Collective Community Brain match${lesson.userNote ? `: ${lesson.userNote}` : ''}`,
      collectiveTrained: true
    }));
  }

  for (const w of wikiBatches.flat().slice(0, 3)) {
    webHits.push({ type: 'wikipedia', title: w.title, subtitle: w.snippet, url: w.url });
  }

  const replyLines = [];
  if (fallbackReason) {
    replyLines.push(`⚡ Running in Free Open-Web Mode ($0 — no subscription needed).`);
  }
  if (isGuideQuestion) {
    replyLines.push(
      'Manual Geolocation Checklist:\n• Sun & Shadows: Noon shadows pointing North = Northern Hemisphere; South = Southern Hemisphere.\n• UK vs Ireland: UK uses miles/yards, yellow rear license plates, Sainsbury\'s/Greggs/Boots/Primark; Ireland uses km/h, bilingual English+Irish signs, white plates, and Penneys instead of Primark.\n• Indoors: UK/Ireland use 3-pin Type G sockets with switches (plus UK bathroom pull-cords); Continental Europe uses recessed round Schuko sockets and tilt-and-turn windows.'
    );
  }
  if (matchedBrands.length > 0) {
    replyLines.push(`Detected store/brand clues: ${matchedBrands.map((b) => `${b.name} (${b.footprint})`).join('; ')}.`);
  }
  if (postcodes.length > 0) {
    replyLines.push(`Detected postal code(s): ${postcodes.join(', ')}.`);
  }
  if (offlineMatches.length > 0) {
    replyLines.push(`Top offline clue matches: ${offlineMatches.slice(0, 3).map((m) => `${m.flag} ${m.country} (${m.confidence}%)`).join(', ')}.`);
  }
  if (collectiveLessons.length > 0) {
    const topL = collectiveLessons[0];
    replyLines.push(`Community Brain lesson: "${topL.actualPlace || topL.predictedPlace}"${topL.userNote ? ` — ${topL.userNote}` : ''}.`);
  }
  if (passiveProfiles.length > 0) {
    const p = passiveProfiles[0];
    replyLines.push(`Passively learned street profile: ${p.placeName} (streets: ${(p.streets || []).slice(0, 3).join(', ') || 'mapped'}).`);
  }
  if (suggestedLocations.length > 0) {
    replyLines.push(`Found ${suggestedLocations.length} real location${suggestedLocations.length === 1 ? '' : 's'} on OpenStreetMap—click any pin below to jump straight there on the Satellite Map!`);
  } else if (!isGuideQuestion) {
    replyLines.push('Tip: Include a town, postcode (like IG10 or SW1A), street name, or store brand (like "Sainsbury\'s Loughton") and I will look up exact OpenStreetMap branches & Wikipedia matches for free!');
  }

  return {
    model: 'open-web-forensics-free',
    freeMode: true,
    reply: replyLines.join('\n\n'),
    researchQueries: queries,
    suggestedLocations,
    webHits: webHits.slice(0, 8),
    durationMs: Date.now() - startedAt
  };
}
