import { haversineKm } from './astronomy.js';
import { buildCoordinateDetails } from './extractor.js';
import { countryCodeToFlag } from './geocoder.js';
import { BRAND_DATABASE } from './brand-intelligence.js';

const PHOTON_BASE = 'https://photon.komoot.io/api/';
const WIKIPEDIA_BASE = 'https://en.wikipedia.org/w/api.php';
const OVERPASS_BASE = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'InternationalPhotoLocator/3.0 (forensic-geolocator)';
const MAX_CACHE = 500;

const groundingCache = new Map();

function cacheGet(key) {
  return groundingCache.has(key) ? groundingCache.get(key) : undefined;
}

function cachePut(key, val) {
  if (groundingCache.size >= MAX_CACHE) {
    const oldest = groundingCache.keys().next().value;
    groundingCache.delete(oldest);
  }
  groundingCache.set(key, val);
}

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

/**
 * Queries Komoot Photon (OpenStreetMap POI/address search) with optional proximity bias.
 */
export async function queryPhoton(query, biasLat = null, biasLon = null, fetchImpl = fetch) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return [];

  const hasBias = typeof biasLat === 'number' && Number.isFinite(biasLat)
    && typeof biasLon === 'number' && Number.isFinite(biasLon);
  const biasKey = hasBias ? `@${biasLat.toFixed(2)},${biasLon.toFixed(2)}` : '';
  const cacheKey = `photon:${cleaned.toLowerCase()}${biasKey}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  let url = `${PHOTON_BASE}?q=${encodeURIComponent(cleaned)}&limit=6&lang=en`;
  if (hasBias) {
    url += `&lat=${encodeURIComponent(biasLat)}&lon=${encodeURIComponent(biasLon)}`;
  }

  try {
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];

    const results = features
      .map((f) => {
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return null;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        const p = f.properties || {};
        const countryCode = String(p.countrycode || '').trim().toUpperCase();
        const streetLine = [p.street, p.housenumber].filter(Boolean).join(' ') || null;
        const city = p.city || p.town || p.village || p.locality || p.district || null;
        const formattedLabel = [
          p.name,
          streetLine,
          p.postcode,
          city,
          p.state,
          p.country
        ].filter(Boolean).join(', ');

        return {
          source: 'OpenStreetMap (Photon)',
          name: p.name || null,
          street: p.street || null,
          housenumber: p.housenumber ? String(p.housenumber) : null,
          postcode: p.postcode || null,
          city,
          state: p.state || null,
          country: p.country || null,
          countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : null,
          osmKey: p.osm_key || null,
          osmValue: p.osm_value || null,
          type: p.type || null,
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          formattedLabel: formattedLabel || `${lat.toFixed(5)}, ${lon.toFixed(5)}`
        };
      })
      .filter(Boolean);

    cachePut(cacheKey, results);
    return results;
  } catch {
    return [];
  }
}

/**
 * Queries English Wikipedia Search + Coordinates API for landmarks, buildings, bridges, and monuments.
 */
export async function queryWikipediaGeo(query, fetchImpl = fetch) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return [];

  const cacheKey = `wiki:${cleaned.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const url = `${WIKIPEDIA_BASE}?action=query&generator=search&gsrsearch=${encodeURIComponent(cleaned)}&gsrlimit=4&prop=coordinates|description&format=json&origin=*`;

  try {
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

    const results = pages
      .map((page) => {
        const coord = Array.isArray(page?.coordinates) ? page.coordinates[0] : null;
        if (!coord) return null;
        const lat = Number(coord.lat);
        const lon = Number(coord.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

        return {
          source: 'Wikipedia',
          name: page.title || null,
          description: page.description || null,
          street: null,
          housenumber: null,
          postcode: null,
          city: null,
          state: null,
          country: null,
          countryCode: null,
          type: 'landmark',
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          formattedLabel: [page.title, page.description].filter(Boolean).join(' — ')
        };
      })
      .filter(Boolean);

    cachePut(cacheKey, results);
    return results;
  } catch {
    return [];
  }
}

const BROAD_METRO_NAMES = new Set([
  'london', 'greater london', 'england', 'scotland', 'wales', 'uk', 'united kingdom', 'britain',
  'great britain', 'ireland', 'manchester', 'greater manchester', 'birmingham', 'leeds', 'glasgow',
  'liverpool', 'bristol', 'edinburgh', 'new york', 'los angeles', 'chicago', 'paris', 'berlin',
  'tokyo', 'sydney', 'melbourne', 'toronto', 'amsterdam', 'madrid', 'rome', 'usa', 'united states',
  'australia', 'canada', 'germany', 'france', 'netherlands', 'spain', 'italy', 'japan', 'supermarket',
  'store', 'shop', 'local', 'express', 'extra', 'metro', 'superstore', 'daily', 'food', 'foodhall',
  'pharmacy', 'bakery', 'coffee', 'station', 'branch', 'high', 'street', 'road'
]);

const GENERIC_CHAIN_ALIASES = new Set([
  ...BRAND_DATABASE.flatMap((b) => [b.name.toLowerCase(), ...b.aliases.map((a) => a.toLowerCase())]),
  "mcdonald's", 'mcdonalds', 'starbucks', 'kfc', 'subway', 'burger king', 'domino', 'shell', 'bp', 'esso', 'texaco', 'ikea', 'zara', 'h&m'
]);

/**
 * Returns true if the candidate's placeName refers to a multi-branch retail chain
 * (like "Sainsbury's", "Sainsbury's London", "Tesco Express", "Greggs") WITHOUT a
 * specific street address, house number, postcode, or non-metro town/suburb disambiguator.
 * Prevents false-snapping generic chain photos to whichever branch sits near a rough center!
 */
export function isGenericChainCandidate(cand = {}) {
  const placeLower = String(cand.placeName || '').trim().toLowerCase();
  if (!placeLower) return false;

  let matchedChainAlias = null;
  for (const alias of GENERIC_CHAIN_ALIASES) {
    if (alias.length < 3) continue;
    if (placeLower === alias || placeLower.includes(alias)) {
      if (!matchedChainAlias || alias.length > matchedChainAlias.length) {
        matchedChainAlias = alias;
      }
    }
  }
  if (!matchedChainAlias) return false;

  // If the candidate has an explicit street address or postcode, it IS disambiguated!
  if (cand.streetAddress && String(cand.streetAddress).trim().length >= 4) {
    return false;
  }

  // Strip the chain name + broad metro words from placeName and city; if a specific town/suburb remains
  // (e.g. "Loughton", "Clapham", "Epping", "Brixton"), it IS branch-specific!
  const remainderPlace = placeLower.replace(matchedChainAlias, ' ');
  const placeSpecTokens = tokenize(remainderPlace).filter((t) => t.length >= 3 && !BROAD_METRO_NAMES.has(t));
  if (placeSpecTokens.length > 0) {
    return false;
  }

  const cityTokens = tokenize(cand.city).filter((t) => t.length >= 3 && !BROAD_METRO_NAMES.has(t));
  if (cityTokens.length > 0) {
    return false;
  }

  // Generic chain with only a broad metro/country (e.g. "Sainsbury's" + "London") — DO NOT blindly snap!
  return true;
}

function isSpecificTier(tier) {
  return tier === 'exact_poi_or_address'
    || tier === 'street_or_intersection'
    || tier === 'neighborhood';
}

function buildCandidateQueries(cand) {
  const queries = [];
  if (Array.isArray(cand.searchQueries)) {
    for (const q of cand.searchQueries) {
      if (typeof q === 'string' && q.trim().length >= 3) {
        queries.push(q.trim());
      }
    }
  }

  const place = String(cand.placeName || '').trim();
  const street = String(cand.streetAddress || '').trim();
  const city = String(cand.city || '').trim();
  const country = String(cand.country || '').trim();

  if (place && place.toLowerCase() !== city.toLowerCase() && place.toLowerCase() !== country.toLowerCase()) {
    const q1 = [place, street, city, country].filter(Boolean).join(' ');
    const q2 = [place, city || country].filter(Boolean).join(' ');
    if (q1) queries.push(q1);
    if (q2) queries.push(q2);
  } else if (street) {
    queries.push([street, city, country].filter(Boolean).join(' '));
  }

  return [...new Set(queries)].slice(0, 3);
}

function scoreGroundingHit(cand, hit, queryTokens) {
  // 1. Country conflict hard rejection
  if (cand.countryCode && hit.countryCode && cand.countryCode.toUpperCase() !== hit.countryCode.toUpperCase()) {
    return { rejected: true, score: -100, distKm: null };
  }

  const hasCandCoords = typeof cand.lat === 'number' && typeof cand.lon === 'number';
  const distKm = hasCandCoords ? haversineKm(cand.lat, cand.lon, hit.lat, hit.lon) : 0;

  // 2. Distance anti-false-snap guard
  const maxDistKm = isSpecificTier(cand.precisionTier) ? 120 : 400;
  if (hasCandCoords && distKm > maxDistKm) {
    return { rejected: true, score: -100, distKm };
  }

  let score = 0;
  const placeTokens = tokenize(cand.placeName);
  const streetTokens = tokenize(cand.streetAddress);
  const hitNameTokens = new Set(tokenize(hit.name));
  const hitStreetTokens = new Set(tokenize([hit.street, hit.formattedLabel].filter(Boolean).join(' ')));

  // Name token match (strongest signal for specific shops/landmarks)
  let matchedPlaceTokens = 0;
  for (const t of placeTokens) {
    if (t.length < 3) continue;
    if (hitNameTokens.has(t)) {
      score += 4;
      matchedPlaceTokens++;
    } else if (hitStreetTokens.has(t)) {
      score += 2;
      matchedPlaceTokens++;
    }
  }

  // Street & house number matches
  for (const t of streetTokens) {
    if (/^\d+[a-z]?$/i.test(t)) {
      if (hit.housenumber && hit.housenumber.toLowerCase() === t.toLowerCase()) {
        score += 4;
      }
    } else if (hitStreetTokens.has(t)) {
      score += 2;
    }
  }

  // Query token overlap
  for (const t of queryTokens) {
    if (t.length >= 4 && (hitNameTokens.has(t) || hitStreetTokens.has(t))) {
      score += 1;
    }
  }

  // Bonus when Photon returns an exact house number / shop / amenity node
  if (hit.housenumber) score += 1.5;
  if (hit.osmKey === 'shop' || hit.osmKey === 'tourism' || hit.osmKey === 'historic' || hit.osmKey === 'amenity') {
    score += 1.5;
  }

  // City agreement
  if (cand.city && hit.city && tokenize(cand.city)[0] === tokenize(hit.city)[0]) {
    score += 2;
  }

  // Proximity bonus
  if (hasCandCoords) {
    if (distKm <= 2) score += 3;
    else if (distKm <= 15) score += 2;
    else if (distKm <= 50) score += 1;
  }

  if (matchedPlaceTokens === 0 && streetTokens.length === 0) {
    score -= 3;
  }

  return { rejected: false, score, distKm };
}

/**
 * Queries OpenStreetMap Overpass API when 2+ store brands/chains are co-located in the same scene
 * (e.g. a Sainsbury's within 130m of a Greggs or Boots inside a city/region) to pinpoint the exact high street!
 */
export async function queryOverpassCoLocatedBrands(brandA, brandB, centerLat, centerLon, searchRadiusKm = 30, fetchImpl = fetch) {
  if (!brandA || !brandB || !Number.isFinite(centerLat) || !Number.isFinite(centerLon)) return [];
  const cleanA = String(brandA).replace(/["\\]/g, '').trim();
  const cleanB = String(brandB).replace(/["\\]/g, '').trim();
  if (cleanA.length < 2 || cleanB.length < 2 || cleanA.toLowerCase() === cleanB.toLowerCase()) return [];

  const radiusM = Math.max(1500, Math.min(45000, Math.round((searchRadiusKm || 25) * 1000)));
  const cacheKey = `overpass:${cleanA.toLowerCase()}+${cleanB.toLowerCase()}@${centerLat.toFixed(2)},${centerLon.toFixed(2)}:${radiusM}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const ql = `[out:json][timeout:4];
(
  nwr["name"~"${cleanA}",i](around:${radiusM},${centerLat},${centerLon});
  nwr["brand"~"${cleanA}",i](around:${radiusM},${centerLat},${centerLon});
)->.a;
(
  nwr(around.a:135)["name"~"${cleanB}",i];
  nwr(around.a:135)["brand"~"${cleanB}",i];
)->.b;
out center 5 .b;`;

  try {
    const res = await fetchImpl(OVERPASS_BASE, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: `data=${encodeURIComponent(ql)}`,
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const hits = elements
      .map((el) => {
        const lat = Number(el.lat ?? el.center?.lat);
        const lon = Number(el.lon ?? el.center?.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const tags = el.tags || {};
        const street = tags['addr:street'] || null;
        const housenumber = tags['addr:housenumber'] || null;
        const city = tags['addr:city'] || tags['addr:town'] || tags['addr:suburb'] || null;
        const postcode = tags['addr:postcode'] || null;
        const name = `${cleanA} + ${tags.name || cleanB} (Co-Located Intersection)`;
        return {
          source: 'OpenStreetMap (Multi-Store Intersection)',
          name,
          street,
          housenumber,
          postcode,
          city,
          state: null,
          country: null,
          countryCode: null,
          osmKey: 'shop',
          osmValue: 'co_located_brands',
          type: 'intersection',
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          formattedLabel: [name, [street, housenumber].filter(Boolean).join(' '), postcode, city].filter(Boolean).join(', ')
        };
      })
      .filter(Boolean);

    cachePut(cacheKey, hits);
    return hits;
  } catch {
    return [];
  }
}

export function applyGroundingSnap(candidate, match) {
  if (!candidate || !match || typeof match.lat !== 'number' || typeof match.lon !== 'number') {
    return candidate;
  }

  const originalLat = candidate.lat;
  const originalLon = candidate.lon;
  const snappedDistanceKm = (typeof originalLat === 'number' && typeof originalLon === 'number')
    ? haversineKm(originalLat, originalLon, match.lat, match.lon)
    : 0;

  let tightenedRadius = candidate.radiusKm || 1;
  if (match.housenumber || match.osmKey === 'shop' || match.osmKey === 'tourism' || match.osmKey === 'historic' || match.source === 'Wikipedia') {
    tightenedRadius = Math.min(tightenedRadius, 0.04); // ~40 meters
  } else if (match.street) {
    tightenedRadius = Math.min(tightenedRadius, 0.25); // ~250 meters
  }

  const streetAddr = [match.street, match.housenumber].filter(Boolean).join(' ') || candidate.streetAddress || null;
  const countryCode = match.countryCode || candidate.countryCode || null;

  return {
    ...candidate,
    lat: match.lat,
    lon: match.lon,
    coordinates: buildCoordinateDetails(match.lat, match.lon),
    radiusKm: Number(tightenedRadius.toFixed(2)) || 0.04,
    streetAddress: streetAddr,
    city: match.city || candidate.city || null,
    country: match.country || candidate.country || null,
    countryCode,
    flag: countryCode ? countryCodeToFlag(countryCode) : candidate.flag,
    grounding: {
      verified: true,
      source: match.source,
      matchedName: match.name || candidate.placeName,
      matchedAddress: match.formattedLabel,
      housenumber: match.housenumber || null,
      street: match.street || null,
      postcode: match.postcode || null,
      snappedDistanceKm,
      originalLat,
      originalLon
    }
  };
}

/**
 * Grounds AI Vision candidates against OpenStreetMap (Photon) and Wikipedia GeoSearch.
 * Returns { candidates, allHits } with bestMatch attached and top verified candidates ready to snap.
 */
export async function groundVisionCandidates(candidates = [], fetchImpl = fetch, detectedBrands = []) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { candidates: [], allHits: [] };
  }

  const brandNames = (Array.isArray(detectedBrands) ? detectedBrands : [])
    .map((b) => (typeof b === 'string' ? b : b?.name))
    .filter(Boolean);

  // Ground top 3 candidates in parallel for high speed
  const topSlice = candidates.slice(0, 3);
  const groundedResults = await Promise.all(topSlice.map(async (cand) => {
    const queries = buildCandidateQueries(cand);
    const canTryBrandPair = brandNames.length >= 2
      && typeof cand.lat === 'number' && typeof cand.lon === 'number'
      && (cand.radiusKm || 50) <= 55;

    if (queries.length === 0 && !canTryBrandPair) {
      return { candidate: cand, topHits: [] };
    }

    const queryTokens = tokenize([...queries, ...brandNames].join(' '));

    const [photonBatches, wikiHits, overpassHits] = await Promise.all([
      Promise.all(queries.map((q) => queryPhoton(q, cand.lat, cand.lon, fetchImpl))),
      queries[0] ? queryWikipediaGeo(queries[0], fetchImpl) : Promise.resolve([]),
      canTryBrandPair
        ? queryOverpassCoLocatedBrands(brandNames[0], brandNames[1], cand.lat, cand.lon, Math.min(45, cand.radiusKm || 25), fetchImpl)
        : Promise.resolve([])
    ]);

    const rawHits = [...overpassHits];
    for (const batch of photonBatches) rawHits.push(...batch);
    rawHits.push(...wikiHits);

    const seen = new Set();
    const scoredHits = [];
    for (const hit of rawHits) {
      const dedupKey = `${hit.lat.toFixed(4)},${hit.lon.toFixed(4)}:${(hit.name || '').toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const { rejected, score, distKm } = scoreGroundingHit(cand, hit, queryTokens);
      if (rejected) continue;
      // Extra boost for verified multi-store spatial intersection!
      const finalScore = hit.osmValue === 'co_located_brands' ? Math.max(score, 7.5) : score;
      scoredHits.push({ ...hit, score: finalScore, distKm });
    }

    scoredHits.sort((a, b) => b.score - a.score || (a.distKm ?? 999) - (b.distKm ?? 999));
    const topHits = scoredHits.slice(0, 4);
    const best = topHits[0];
    const isGenericChain = isGenericChainCandidate(cand);
    const hasCoLocationProof = best?.osmValue === 'co_located_brands';

    // CRITICAL ANTI-FALSE-SNAP GUARD:
    // Never snap a generic multi-branch chain (like "Sainsbury's" in "London") to a random nearby branch
    // (like Greenwich) unless we have specific street/town/suburb disambiguation or multi-store intersection proof!
    if (best && best.score >= 5.5 && (!isGenericChain || hasCoLocationProof)) {
      return {
        candidate: {
          ...applyGroundingSnap(cand, best),
          groundingScore: best.score,
          groundingHits: topHits
        },
        topHits: topHits.map((h) => ({ candidateRank: cand.rank, ...h }))
      };
    }

    return {
      candidate: {
        ...cand,
        genericChainGuardTriggered: isGenericChain,
        groundingScore: best?.score ?? 0,
        groundingHits: topHits
      },
      topHits: topHits.map((h) => ({ candidateRank: cand.rank, ...h }))
    };
  }));

  const enriched = groundedResults.map((r) => r.candidate);
  const allHits = groundedResults.flatMap((r) => r.topHits);

  for (let i = 3; i < candidates.length; i++) {
    enriched.push(candidates[i]);
  }

  return { candidates: enriched, allHits };
}
