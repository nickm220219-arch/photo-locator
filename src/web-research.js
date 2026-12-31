import { queryPhoton } from './grounding.js';
import { haversineKm } from './astronomy.js';

const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const OVERPASS_API = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'InternationalPhotoLocator/3.1 (https://github.com/nickm220219-arch/photo-locator)';
const MAX_CACHE = 300;

const webCache = new Map();

function cacheGet(key) {
  return webCache.has(key) ? webCache.get(key) : undefined;
}

function cachePut(key, val) {
  if (webCache.size >= MAX_CACHE) {
    webCache.delete(webCache.keys().next().value);
  }
  webCache.set(key, val);
}

function stripHtmlTags(str) {
  return String(str || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Searches English Wikipedia full-text index for real-world descriptions of towns,
 * roads, shopping centres, architecture, and local landmarks.
 */
export async function searchWikipediaSnippets(query, fetchImpl = fetch) {
  const cleaned = String(query || '').trim();
  if (cleaned.length < 3) return [];

  const cacheKey = `wikisnippet:${cleaned.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const url = `${WIKIPEDIA_API}?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}&srlimit=4&format=json&origin=*`;
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.query?.search) ? data.query.search : [];
    const results = list.map((item) => ({
      title: item.title,
      snippet: stripHtmlTags(item.snippet),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
      query: cleaned
    }));
    cachePut(cacheKey, results);
    return results;
  } catch {
    return [];
  }
}

/**
 * Queries OpenStreetMap Overpass for real-world surrounding streets, transit stations,
 * neighboring shops, and landmarks within 180m of a candidate location so Pass 2 can
 * verify whether the candidate's actual surroundings match the user's photo!
 */
export async function fetchOsmSurroundingContext(lat, lon, fetchImpl = fetch) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const cacheKey = `osmctx:${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const ql = `[out:json][timeout:4];
(
  way["highway"]["name"](around:160,${lat},${lon});
  nwr["shop"]["name"](around:180,${lat},${lon});
  nwr["amenity"~"cafe|restaurant|pub|bank|pharmacy|fast_food|parking|fuel|post_office"]["name"](around:180,${lat},${lon});
  nwr["railway"~"station|halt|subway_entrance"]["name"](around:350,${lat},${lon});
  nwr["public_transport"="station"]["name"](around:350,${lat},${lon});
);
out tags 35;`;

  try {
    const res = await fetchImpl(OVERPASS_API, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: `data=${encodeURIComponent(ql)}`,
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const streets = new Set();
    const stations = new Set();
    const nearbyShops = new Set();

    for (const el of elements) {
      const tags = el.tags || {};
      const name = String(tags.name || '').trim();
      if (!name) continue;
      if (tags.highway) streets.add(name);
      else if (tags.railway || tags.public_transport) stations.add(name);
      else if (tags.shop || tags.amenity) nearbyShops.add(name);
    }

    const ctx = {
      lat,
      lon,
      nearbyStreets: [...streets].slice(0, 6),
      nearbyStations: [...stations].slice(0, 4),
      nearbyShops: [...nearbyShops].slice(0, 8)
    };
    cachePut(cacheKey, ctx);
    return ctx;
  } catch {
    return null;
  }
}

/**
 * Fetches real geotagged street-level reference photos from Wikimedia Commons (including
 * Geograph Britain & Ireland) near a candidate coordinate for Pass 2 visual cross-checking!
 */
export async function fetchWikimediaReferencePhotos(lat, lon, fetchImpl = fetch, maxPhotos = 1) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];

  const cacheKey = `commonsref:${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const url = `${COMMONS_API}?action=query&generator=geosearch&ggscoord=${encodeURIComponent(`${lat}|${lon}`)}&ggsradius=320&ggsnamespace=6&ggslimit=5&prop=imageinfo|coordinates&iiprop=url|mime&iiurlwidth=480&format=json&origin=*`;

  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

    const candidates = pages
      .map((p) => {
        const info = Array.isArray(p.imageinfo) ? p.imageinfo[0] : null;
        const coord = Array.isArray(p.coordinates) ? p.coordinates[0] : null;
        if (!info?.thumburl) return null;
        const mime = String(info.mime || '');
        if (!/image\/(jpeg|png|webp)/i.test(mime)) return null;
        const title = String(p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
        const pLat = coord ? Number(coord.lat) : lat;
        const pLon = coord ? Number(coord.lon) : lon;
        return {
          title,
          lat: Number(pLat.toFixed(6)),
          lon: Number(pLon.toFixed(6)),
          distMeters: Math.round(haversineKm(lat, lon, pLat, pLon) * 1000),
          thumbUrl: info.thumburl,
          pageUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title || '')}`,
          mimeType: 'image/jpeg'
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distMeters - b.distMeters)
      .slice(0, maxPhotos);

    // Download small 480px thumbnail bytes for visual comparison in Pass 2
    const withBuffers = [];
    for (const ref of candidates) {
      try {
        const imgRes = await fetchImpl(ref.thumbUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(4000)
        });
        if (!imgRes.ok) continue;
        const arrBuf = await imgRes.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (buf.length > 1000 && buf.length < 1_500_000) {
          withBuffers.push({
            ...ref,
            buffer: buf,
            mimeType: imgRes.headers.get('content-type') || 'image/jpeg'
          });
        }
      } catch {
        // Ignore thumbnail download timeout
      }
    }

    cachePut(cacheKey, withBuffers);
    return withBuffers;
  } catch {
    return [];
  }
}

/**
 * Searches OpenStreetMap (Photon) for similar branches / locations across the region
 * (e.g. multiple Sainsbury's branches around London/Essex or similar landmarks) so Pass 2
 * and the user can compare real candidate locations instead of locking blindly onto one wrong branch!
 */
export async function findSimilarLocations({
  candidates = [],
  matchedBrands = [],
  webSearchQueries = [],
  fetchImpl = fetch
}) {
  const queries = [];
  const primary = candidates[0];
  const biasLat = primary?.lat ?? null;
  const biasLon = primary?.lon ?? null;

  for (const q of (Array.isArray(webSearchQueries) ? webSearchQueries : [])) {
    if (typeof q === 'string' && q.trim().length >= 3) queries.push(q.trim());
  }

  for (const c of candidates.slice(0, 3)) {
    if (Array.isArray(c.searchQueries)) {
      for (const q of c.searchQueries.slice(0, 2)) {
        if (typeof q === 'string' && q.trim().length >= 3) queries.push(q.trim());
      }
    }
    const label = [c.placeName, c.city || c.region || c.country].filter(Boolean).join(' ');
    if (label.length >= 4) queries.push(label);
  }

  // If a store brand was detected (e.g. Sainsbury's, Tesco), also search brand + region/city
  const topBrand = matchedBrands?.[0]?.name;
  if (topBrand && primary) {
    const regionScope = primary.city || primary.region || primary.country;
    if (regionScope) queries.push(`${topBrand} ${regionScope}`);
  }

  const uniqueQueries = [...new Set(queries)].slice(0, 4);
  if (uniqueQueries.length === 0) return [];

  const batches = await Promise.all(
    uniqueQueries.map((q) => queryPhoton(q, biasLat, biasLon, fetchImpl))
  );

  const seen = new Set();
  const similar = [];
  const expectedCountry = primary?.countryCode ? primary.countryCode.toUpperCase() : null;

  for (const batch of batches) {
    for (const hit of batch) {
      if (expectedCountry && hit.countryCode && hit.countryCode.toUpperCase() !== expectedCountry) {
        continue;
      }
      const key = `${hit.lat.toFixed(3)},${hit.lon.toFixed(3)}:${(hit.name || hit.street || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const distKm = (typeof biasLat === 'number' && typeof biasLon === 'number')
        ? haversineKm(biasLat, biasLon, hit.lat, hit.lon)
        : null;

      similar.push({
        name: hit.name || hit.street || 'Matching Location',
        street: [hit.street, hit.housenumber].filter(Boolean).join(' ') || null,
        city: hit.city || null,
        postcode: hit.postcode || null,
        country: hit.country || null,
        countryCode: hit.countryCode || null,
        formattedLabel: hit.formattedLabel,
        lat: hit.lat,
        lon: hit.lon,
        distKm,
        source: hit.source
      });
    }
  }

  // Keep up to 6 distinct, closest/most relevant similar locations
  return similar
    .sort((a, b) => (a.distKm ?? 9999) - (b.distKm ?? 9999))
    .slice(0, 6);
}

/**
 * Orchestrates live parallel web research for Pass 1 candidates:
 * 1. Wikipedia full-text web snippets
 * 2. Similar candidate branches/places across OpenStreetMap
 * 3. Real surrounding OSM streets, stations & neighboring shops for top candidates
 * 4. Real Wikimedia Commons geotagged reference photo(s) near Candidate #1 for visual comparison
 */
export async function runWebResearchForCandidates({
  candidates = [],
  matchedBrands = [],
  webSearchQueries = [],
  fetchImpl = fetch
}) {
  const primary = candidates[0];
  const secondary = candidates[1];

  const wikiQueries = [];
  if (Array.isArray(webSearchQueries)) {
    wikiQueries.push(...webSearchQueries.filter((q) => typeof q === 'string' && q.trim().length >= 3));
  }
  if (primary?.placeName) {
    wikiQueries.push([primary.placeName, primary.city || primary.region || primary.country].filter(Boolean).join(' '));
  }
  const uniqueWikiQueries = [...new Set(wikiQueries)].slice(0, 2);

  const [wikiBatches, similarLocations, primaryContext, secondaryContext, refPhotos] = await Promise.all([
    Promise.all(uniqueWikiQueries.map((q) => searchWikipediaSnippets(q, fetchImpl))),
    findSimilarLocations({ candidates, matchedBrands, webSearchQueries, fetchImpl }),
    primary && Number.isFinite(primary.lat) && Number.isFinite(primary.lon)
      ? fetchOsmSurroundingContext(primary.lat, primary.lon, fetchImpl)
      : Promise.resolve(null),
    secondary && Number.isFinite(secondary.lat) && Number.isFinite(secondary.lon)
      ? fetchOsmSurroundingContext(secondary.lat, secondary.lon, fetchImpl)
      : Promise.resolve(null),
    primary && Number.isFinite(primary.lat) && Number.isFinite(primary.lon) && (primary.radiusKm || 50) <= 25
      ? fetchWikimediaReferencePhotos(primary.lat, primary.lon, fetchImpl, 1)
      : Promise.resolve([])
  ]);

  const seenTitles = new Set();
  const wikipediaSnippets = [];
  for (const batch of wikiBatches) {
    for (const s of batch) {
      if (seenTitles.has(s.title)) continue;
      seenTitles.add(s.title);
      wikipediaSnippets.push(s);
    }
  }

  return {
    queriesRun: [...new Set([...uniqueWikiQueries, ...similarLocations.slice(0, 2).map((s) => s.name)])].slice(0, 5),
    wikipediaSnippets: wikipediaSnippets.slice(0, 5),
    similarLocations,
    nearbyContexts: [
      primaryContext ? { rank: 1, placeName: primary.placeName, ...primaryContext } : null,
      secondaryContext ? { rank: 2, placeName: secondary.placeName, ...secondaryContext } : null
    ].filter(Boolean),
    referencePhotos: refPhotos
  };
}
