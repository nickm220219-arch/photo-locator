import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadOrCreateMasterKey,
  deriveScopedKey,
  encryptJson,
  decryptJson
} from './crypto-vault.js';
import { haversineKm } from './astronomy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PASSIVE_PATH = path.resolve(__dirname, '..', 'data', 'passive-knowledge.enc');
const PASSIVE_AAD = 'geoforensics:passive-street-knowledge:v1';
const MAX_PASSIVE_RECORDS = 400;
const USER_AGENT = 'GeoForensicsStudio/3.0 (passive-street-learning)';

let fallbackPassiveCache = [];

function resolvePassivePath(customPath = null) {
  if (customPath) return customPath;
  if (process.env.PASSIVE_KNOWLEDGE_PATH) return process.env.PASSIVE_KNOWLEDGE_PATH;
  if (process.env.DATA_DIR) return path.join(process.env.DATA_DIR, 'passive-knowledge.enc');
  return DEFAULT_PASSIVE_PATH;
}

async function getPassiveKey(filePath) {
  const masterKey = await loadOrCreateMasterKey(path.dirname(filePath));
  return deriveScopedKey(masterKey, 'passive-street-knowledge');
}

export function buildGoogleStreetViewUrl(lat, lon, heading = null) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const base = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}`;
  return (heading !== null && heading !== undefined && Number.isFinite(Number(heading)))
    ? `${base}&heading=${Math.round(Number(heading))}`
    : base;
}

export async function loadPassiveKnowledge(customPath = null) {
  const filePath = resolvePassivePath(customPath);
  try {
    const raw = await fs.readFile(filePath);
    if (raw.length >= 4 && raw.subarray(0, 4).toString('ascii') === 'GFV1') {
      const key = await getPassiveKey(filePath);
      const parsed = decryptJson(raw, key, PASSIVE_AAD);
      return Array.isArray(parsed) ? parsed : [];
    }
    const parsed = JSON.parse(raw.toString('utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return customPath ? [] : [...fallbackPassiveCache];
  }
}

async function savePassiveKnowledge(records, customPath = null) {
  const trimmed = records.slice(-MAX_PASSIVE_RECORDS);
  const filePath = resolvePassivePath(customPath);
  if (!customPath) fallbackPassiveCache = trimmed;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const key = await getPassiveKey(filePath);
    const enc = encryptJson(trimmed, key, PASSIVE_AAD);
    const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fs.writeFile(tmp, enc, { mode: 0o600 });
    await fs.rename(tmp, filePath);
  } catch {
    // Graceful in-memory fallback
  }
  return trimmed;
}

/**
 * Official Google Street View Metadata API lookup (when GOOGLE_MAPS_API_KEY is configured).
 * Returns panoId, capture date, and snapped street-view road coordinates with zero scraping.
 */
export async function fetchGoogleStreetViewMetadata(lat, lon, fetchImpl = fetch) {
  const apiKey = String(process.env.GOOGLE_MAPS_API_KEY || '').trim();
  const viewerUrl = buildGoogleStreetViewUrl(lat, lon);
  if (!apiKey) {
    return {
      apiChecked: false,
      available: null,
      viewerUrl,
      panoId: null,
      captureDate: null
    };
  }
  try {
    const url = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat.toFixed(6)},${lon.toFixed(6)}&radius=120&source=outdoor&key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return { apiChecked: true, available: false, viewerUrl, panoId: null, captureDate: null };
    const data = await res.json();
    if (data?.status === 'OK') {
      return {
        apiChecked: true,
        available: true,
        viewerUrl: buildGoogleStreetViewUrl(data.location?.lat ?? lat, data.location?.lng ?? lon),
        panoId: data.pano_id || null,
        captureDate: data.date || null,
        snappedLat: data.location?.lat ?? lat,
        snappedLon: data.location?.lng ?? lon
      };
    }
    return { apiChecked: true, available: false, viewerUrl, panoId: null, captureDate: null };
  } catch {
    return { apiChecked: false, available: null, viewerUrl, panoId: null, captureDate: null };
  }
}

/**
 * Fetches rich OpenStreetMap Overpass architectural, roof, material, road-ref, transit,
 * and neighboring store fingerprints within 160m so the AI passively learns real street profiles!
 */
async function fetchStreetArchitectureProfile(lat, lon, fetchImpl = fetch) {
  const query = `[out:json][timeout:6];(
    way(around:150,${lat},${lon})["building"];
    way(around:150,${lat},${lon})["highway"]["name"];
    node(around:180,${lat},${lon})["shop"]["name"];
    way(around:180,${lat},${lon})["shop"]["name"];
    node(around:250,${lat},${lon})["public_transport"];
    node(around:250,${lat},${lon})["railway"="station"];
  );out tags 45;`;

  try {
    const res = await fetchImpl('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(5500)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const streets = new Set();
    const roadRefs = new Set();
    const shops = new Set();
    const stations = new Set();
    const materials = new Set();
    const roofShapes = new Set();
    const postcodes = new Set();

    for (const el of elements) {
      const t = el.tags || {};
      if (t.highway && t.name) streets.add(t.name);
      if (t.ref && t.highway) roadRefs.add(t.ref);
      if (t.shop && t.name) shops.add(t.name);
      if ((t.railway === 'station' || t.public_transport) && t.name) stations.add(t.name);
      if (t['building:material']) materials.add(t['building:material']);
      if (t['building:colour']) materials.add(`facade:${t['building:colour']}`);
      if (t['roof:shape']) roofShapes.add(t['roof:shape']);
      if (t['roof:material']) roofShapes.add(t['roof:material']);
      if (t['addr:postcode']) postcodes.add(t['addr:postcode']);
    }

    return {
      streets: [...streets].slice(0, 6),
      roadRefs: [...roadRefs].slice(0, 4),
      shops: [...shops].slice(0, 8),
      stations: [...stations].slice(0, 4),
      buildingMaterials: [...materials].slice(0, 5),
      roofStyles: [...roofShapes].slice(0, 4),
      postcodes: [...postcodes].slice(0, 4)
    };
  } catch {
    return null;
  }
}

/**
 * Fetches geotagged street-level Wikimedia Commons photo titles/descriptions near (lat, lon)
 * to learn recognizable facades, signage, and local landmarks passively.
 */
async function fetchNearbyStreetPhotoTitles(lat, lon, fetchImpl = fetch) {
  try {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggsnamespace=6&ggscoord=${lat}|${lon}&ggsradius=250&ggslimit=4&prop=coordinates&format=json&origin=*`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    return pages
      .map((p) => String(p.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 4);
  } catch {
    return [];
  }
}

/**
 * Passively learns street-level, architectural, store-context, and Google Street View
 * knowledge for any confirmed or scanned location and merges it into the shared
 * encrypted global knowledge base so ALL users benefit automatically!
 */
export async function harvestPassiveKnowledgeForPlace({
  placeName,
  city = null,
  country = null,
  countryCode = null,
  lat,
  lon,
  brands = [],
  visualClues = [],
  source = 'scan',
  customPath = null,
  fetchImpl = fetch
} = {}) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  const [streetView, osmProfile, streetPhotoTitles] = await Promise.all([
    fetchGoogleStreetViewMetadata(lat, lon, fetchImpl),
    fetchStreetArchitectureProfile(lat, lon, fetchImpl),
    fetchNearbyStreetPhotoTitles(lat, lon, fetchImpl)
  ]);

  const records = await loadPassiveKnowledge(customPath);
  // Deduplicate/merge if we already passively learned this exact spot (within 180m)
  const existingIdx = records.findIndex((r) => (
    typeof r.lat === 'number' && typeof r.lon === 'number'
    && haversineKm(r.lat, r.lon, lat, lon) <= 0.18
  ));

  const mergedBrands = new Set([
    ...(existingIdx >= 0 ? (records[existingIdx].brands || []) : []),
    ...(Array.isArray(brands) ? brands : []),
    ...(osmProfile?.shops || []).slice(0, 4)
  ].map((s) => String(s).trim()).filter(Boolean));

  const mergedClues = new Set([
    ...(existingIdx >= 0 ? (records[existingIdx].visualClues || []) : []),
    ...(Array.isArray(visualClues) ? visualClues : [])
  ].map((s) => String(s).trim()).filter(Boolean));

  const entry = {
    placeName: String(placeName || osmProfile?.streets?.[0] || 'Learned Street Location').slice(0, 180),
    city: city || (existingIdx >= 0 ? records[existingIdx].city : null),
    country: country || (existingIdx >= 0 ? records[existingIdx].country : null),
    countryCode: countryCode ? String(countryCode).toUpperCase().slice(0, 2) : (existingIdx >= 0 ? records[existingIdx].countryCode : null),
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    brands: [...mergedBrands].slice(0, 10),
    visualClues: [...mergedClues].slice(0, 8),
    streets: osmProfile?.streets?.length ? osmProfile.streets : (existingIdx >= 0 ? records[existingIdx].streets : []),
    roadRefs: osmProfile?.roadRefs?.length ? osmProfile.roadRefs : (existingIdx >= 0 ? records[existingIdx].roadRefs : []),
    stations: osmProfile?.stations?.length ? osmProfile.stations : (existingIdx >= 0 ? records[existingIdx].stations : []),
    postcodes: osmProfile?.postcodes?.length ? osmProfile.postcodes : (existingIdx >= 0 ? records[existingIdx].postcodes : []),
    buildingMaterials: osmProfile?.buildingMaterials?.length ? osmProfile.buildingMaterials : (existingIdx >= 0 ? records[existingIdx].buildingMaterials : []),
    roofStyles: osmProfile?.roofStyles?.length ? osmProfile.roofStyles : (existingIdx >= 0 ? records[existingIdx].roofStyles : []),
    streetPhotoTitles: streetPhotoTitles.length ? streetPhotoTitles : (existingIdx >= 0 ? records[existingIdx].streetPhotoTitles : []),
    streetView: {
      viewerUrl: streetView.viewerUrl,
      available: streetView.available,
      panoId: streetView.panoId,
      captureDate: streetView.captureDate
    },
    observations: (existingIdx >= 0 ? (records[existingIdx].observations || 1) : 0) + 1,
    source,
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) records[existingIdx] = entry;
  else records.push(entry);

  await savePassiveKnowledge(records, customPath);
  return entry;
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
 * Retrieves the most relevant passively learned street-level & architectural profiles
 * for ANY user's current scan or Light Gemini chat!
 */
export async function retrieveRelevantPassiveKnowledge({
  brands = [],
  countryCode = null,
  textSnippets = [],
  lat = null,
  lon = null
} = {}, limit = 4, customPath = null) {
  const records = await loadPassiveKnowledge(customPath);
  if (records.length === 0) return [];

  const qBrands = new Set(brands.map((b) => String(b).toLowerCase()));
  const qTokens = new Set(tokenize([...brands, ...textSnippets].join(' ')));
  const cc = countryCode ? String(countryCode).toUpperCase() : null;

  const scored = records.map((rec) => {
    let score = 0;
    for (const b of (rec.brands || [])) {
      if (qBrands.has(b.toLowerCase())) score += 5;
    }
    if (cc && rec.countryCode === cc) score += 2;
    if (typeof lat === 'number' && typeof lon === 'number' && typeof rec.lat === 'number' && typeof rec.lon === 'number') {
      const dist = haversineKm(lat, lon, rec.lat, rec.lon);
      if (dist <= 5) score += 6;
      else if (dist <= 30) score += 3;
    }

    const rTokens = tokenize([
      rec.placeName,
      rec.city,
      ...(rec.streets || []),
      ...(rec.stations || []),
      ...(rec.postcodes || []),
      ...(rec.streetPhotoTitles || []),
      ...(rec.visualClues || [])
    ].join(' '));

    let hits = 0;
    for (const t of rTokens) {
      if (t.length >= 3 && qTokens.has(t)) hits++;
    }
    score += Math.min(6, hits * 1.4);
    score += Math.min(2, (rec.observations || 1) * 0.4);
    return { rec, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.filter((s) => s.score >= 2).slice(0, limit).map((s) => s.rec);
}

export function formatPassiveKnowledgeForPrompt(items = []) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const lines = items.map((k, i) => {
    const parts = [
      `${i + 1}. "${k.placeName}" (${k.lat}, ${k.lon})${k.city ? `, ${k.city}` : ''}`,
      k.streets?.length ? `Streets: [${k.streets.join(', ')}]` : null,
      k.stations?.length ? `Stations: [${k.stations.join(', ')}]` : null,
      k.postcodes?.length ? `Postcodes: [${k.postcodes.join(', ')}]` : null,
      k.brands?.length ? `Nearby Brands/Shops: [${k.brands.slice(0, 5).join(', ')}]` : null,
      k.buildingMaterials?.length ? `Facade/Materials: [${k.buildingMaterials.join(', ')}]` : null,
      k.streetPhotoTitles?.length ? `Street-Level Photos: [${k.streetPhotoTitles.slice(0, 2).join('; ')}]` : null,
      k.streetView?.captureDate ? `Google Street View verified (${k.streetView.captureDate})` : null
    ].filter(Boolean);
    return parts.join(' • ');
  });
  return `PASSIVELY LEARNED STREET-LEVEL & MAP PROFILES (Shared across all users):\n${lines.join('\n')}`;
}

export async function getPassiveLearningStats(customPath = null) {
  const records = await loadPassiveKnowledge(customPath);
  return {
    totalLearnedSpots: records.length,
    googleStreetViewApiEnabled: Boolean(String(process.env.GOOGLE_MAPS_API_KEY || '').trim()),
    recentSpots: [...records].reverse().slice(0, 12).map((r) => ({
      placeName: r.placeName,
      city: r.city,
      countryCode: r.countryCode,
      observations: r.observations || 1,
      streetsCount: r.streets?.length || 0,
      hasStreetView: Boolean(r.streetView?.viewerUrl),
      updatedAt: r.updatedAt
    }))
  };
}
