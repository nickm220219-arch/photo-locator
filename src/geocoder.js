const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const BIGDATACLOUD_BASE = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const USER_AGENT = 'InternationalPhotoLocator/1.0 (local-desktop-tool)';
const MIN_INTERVAL_MS = 1100;
const MAX_CACHE_ENTRIES = 500;

const cache = new Map();
let queuePromise = Promise.resolve();
let lastRequestAt = 0;

function cacheSet(key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, value);
}

function enqueueNominatim(task) {
  const run = async () => {
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < MIN_INTERVAL_MS) {
      await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL_MS - elapsed));
    }
    lastRequestAt = Date.now();
    return task();
  };

  const result = queuePromise.then(run, run);
  queuePromise = result.catch(() => {});
  return result;
}

export function countryCodeToFlag(iso2) {
  if (!iso2 || typeof iso2 !== 'string') return '';
  const code = iso2.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(
    0x1f1e6 + (code.charCodeAt(0) - 65),
    0x1f1e6 + (code.charCodeAt(1) - 65)
  );
}

function normalizeNominatimAddress(item) {
  const addr = item.address || {};
  const namedetails = item.namedetails || {};
  const countryCode = (addr.country_code || '').toUpperCase();
  const englishName = namedetails['name:en'] || item.name || null;
  const rawNative = namedetails.name || null;
  const nativeName = rawNative && englishName && rawNative !== englishName
    ? rawNative
    : (rawNative && !englishName ? rawNative : null);

  const landmark = item.name
    || addr.amenity
    || addr.tourism
    || addr.building
    || addr.historic
    || addr.leisure
    || null;

  const street = [addr.house_number, addr.road || addr.pedestrian || addr.street]
    .filter(Boolean)
    .join(' ') || null;

  const neighborhood = addr.neighbourhood
    || addr.suburb
    || addr.quarter
    || addr.city_district
    || addr.borough
    || null;

  const city = addr.city
    || addr.town
    || addr.village
    || addr.municipality
    || addr.hamlet
    || addr.county
    || null;

  const region = addr.state
    || addr.province
    || addr.region
    || addr.state_district
    || addr.prefecture
    || null;

  return {
    displayName: item.display_name || [landmark, street, city, region, addr.country].filter(Boolean).join(', '),
    nativeName,
    landmark,
    street,
    neighborhood,
    city,
    region,
    postcode: addr.postcode || null,
    country: addr.country || null,
    countryCode: countryCode || null,
    flag: countryCodeToFlag(countryCode),
    provider: 'OpenStreetMap Nominatim'
  };
}

function normalizeBigDataCloud(data) {
  const countryCode = (data.countryCode || '').toUpperCase();
  const city = data.city || data.locality || null;
  const region = data.principalSubdivision || null;
  const country = data.countryName || null;
  const displayName = [data.locality, city !== data.locality ? city : null, region, country]
    .filter(Boolean)
    .join(', ') || 'Unknown location';

  return {
    displayName,
    nativeName: null,
    landmark: null,
    street: null,
    neighborhood: data.locality || null,
    city,
    region,
    postcode: data.postcode || null,
    country,
    countryCode: countryCode || null,
    flag: countryCodeToFlag(countryCode),
    provider: 'BigDataCloud'
  };
}

async function fetchNominatimReverse(lat, lon) {
  return enqueueNominatim(async () => {
    const url = `${NOMINATIM_BASE}/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1&namedetails=1&accept-language=en`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      throw new Error(`Nominatim HTTP ${res.status}`);
    }
    const data = await res.json();
    if (data.error) {
      throw new Error(data.error);
    }
    return normalizeNominatimAddress(data);
  });
}

async function fetchBigDataCloudReverse(lat, lon) {
  const url = `${BIGDATACLOUD_BASE}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    throw new Error(`BigDataCloud HTTP ${res.status}`);
  }
  const data = await res.json();
  return normalizeBigDataCloud(data);
}

export async function reverseGeocode(lat, lon) {
  const key = `rev:${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (cache.has(key)) {
    return { ...cache.get(key), cached: true };
  }

  try {
    const result = await fetchNominatimReverse(lat, lon);
    cacheSet(key, result);
    return { ...result, cached: false };
  } catch (nominatimErr) {
    try {
      const fallback = await fetchBigDataCloudReverse(lat, lon);
      cacheSet(key, fallback);
      return { ...fallback, cached: false };
    } catch (bdcErr) {
      return {
        displayName: `Coordinates ${lat.toFixed(5)}, ${lon.toFixed(5)} (geocoding unavailable)`,
        nativeName: null,
        landmark: null,
        street: null,
        neighborhood: null,
        city: null,
        region: null,
        postcode: null,
        country: null,
        countryCode: null,
        flag: '',
        provider: 'Unavailable',
        error: `${nominatimErr.message}; ${bdcErr.message}`,
        cached: false
      };
    }
  }
}

export async function searchPlace(query) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return [];

  const key = `search:${cleaned.toLowerCase()}`;
  if (cache.has(key)) {
    return cache.get(key);
  }

  const results = await enqueueNominatim(async () => {
    const url = `${NOMINATIM_BASE}/search?format=jsonv2&addressdetails=1&namedetails=1&limit=5&accept-language=en&q=${encodeURIComponent(cleaned)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      throw new Error(`Nominatim search HTTP ${res.status}`);
    }
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    return items.map((item) => {
      const normalized = normalizeNominatimAddress(item);
      return {
        lat: Number(item.lat),
        lon: Number(item.lon),
        displayName: normalized.displayName,
        nativeName: normalized.nativeName,
        countryCode: normalized.countryCode,
        flag: normalized.flag,
        address: normalized
      };
    });
  });

  cacheSet(key, results);
  return results;
}
