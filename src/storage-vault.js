import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_SCANS = 300;
const MAX_SEARCHES = 200;
const MAX_MEDIA_BYTES = 12 * 1024 * 1024; // Store up to 12 MB per original image cleanly

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/tiff': '.tiff'
};

const EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tiff': 'image/tiff'
};

export function resolveDataDir(customDir = null) {
  return customDir || process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
}

function isValidId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

function buildScanIndexEntry(id, record, mediaFile = null, mediaMimeType = null, mediaBytes = 0) {
  const data = record.data || {};
  const topCand = data.vision?.candidates?.[0] || null;
  const coords = data.coordinates || (topCand && typeof topCand.lat === 'number' && typeof topCand.lon === 'number'
    ? { lat: topCand.lat, lon: topCand.lon }
    : null);

  const placeName = data.hasLocation
    ? (data.address?.landmark || data.address?.city || data.address?.displayName || 'EXIF GPS Location')
    : (topCand?.placeName || topCand?.generalArea || data.address?.displayName || 'Unlocated Media');

  const generalArea = data.hasLocation
    ? [data.address?.city, data.address?.region, data.address?.country].filter(Boolean).join(', ')
    : (topCand?.generalArea || [topCand?.city, topCand?.country].filter(Boolean).join(', ') || '');

  const brands = (data.vision?.matchedBrands || []).map((b) => b.name).filter(Boolean).slice(0, 8);

  return {
    id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    filename: String(data.filename || 'photo').slice(0, 180),
    mediaType: data.localVisual?.mediaType || 'photo',
    hasLocation: Boolean(data.hasLocation || coords),
    locationSource: data.locationSource || (data.hasLocation ? 'exif' : (coords ? 'ai_vision' : 'none')),
    placeName: String(placeName).slice(0, 200),
    generalArea: String(generalArea).slice(0, 200),
    countryCode: data.address?.countryCode || topCand?.countryCode || null,
    flag: data.address?.flag || topCand?.flag || null,
    lat: coords ? Number(coords.lat) : null,
    lon: coords ? Number(coords.lon) : null,
    precisionPct: data.hasLocation ? 99 : (topCand?.precisionPct ?? null),
    confidencePct: data.hasLocation ? 100 : (topCand?.confidencePct ?? null),
    candidateCount: data.vision?.candidates?.length || (data.hasLocation ? 1 : 0),
    brands,
    verdict: record.feedbackVerdict || null,
    chatCount: Array.isArray(record.chatHistory) ? record.chatHistory.length : 0,
    mediaFile: mediaFile || record.mediaFile || null,
    mediaMimeType: mediaMimeType || record.mediaMimeType || null,
    mediaBytes: mediaBytes || record.mediaBytes || 0,
    mediaUrl: (mediaFile || record.mediaFile) ? `/api/storage/media/${id}` : null
  };
}

/**
 * Persistent Storage Vault for EVERYTHING in GeoForensics Studio:
 *  - Every analyzed photo/video report (EXIF, astronomy, AI vision, candidates, web research)
 *  - Stored photo/keyframe preview files for instant reload & follow-up Light Gemini visual chat
 *  - Every Light Gemini Research Chat thread
 *  - Every manual address / coordinate / postcode search
 *  - Unified with Training Memory inside DATA_DIR (local ./data or Railway persistent volume /app/data)
 */
export function createStorageVault(customDir = null) {
  const dataDir = resolveDataDir(customDir);
  const scansDir = path.join(dataDir, 'scans');
  const mediaDir = path.join(dataDir, 'media');
  const scansIndexPath = path.join(dataDir, 'scans-index.json');
  const searchesPath = path.join(dataDir, 'searches.json');

  // Lightweight serialize queue to avoid concurrent index write races
  let writeChain = Promise.resolve();
  const enqueue = (fn) => {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => {});
    return next;
  };

  async function ensureDirs() {
    await fs.mkdir(scansDir, { recursive: true });
    await fs.mkdir(mediaDir, { recursive: true });
  }

  async function loadIndex() {
    const list = await readJsonSafe(scansIndexPath, []);
    return Array.isArray(list) ? list : [];
  }

  async function saveScan({ data, imageBuffer = null, imageMimeType = 'image/jpeg', chatHistory = [], feedbackVerdict = null } = {}) {
    return enqueue(async () => {
      await ensureDirs();
      const id = newId();
      const now = new Date().toISOString();

      let mediaFile = null;
      let mediaMimeType = null;
      let mediaBytes = 0;

      if (Buffer.isBuffer(imageBuffer) && imageBuffer.length > 0 && imageBuffer.length <= MAX_MEDIA_BYTES) {
        const cleanMime = String(imageMimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();
        const ext = MIME_TO_EXT[cleanMime] || '.jpg';
        mediaFile = `${id}${ext}`;
        mediaMimeType = EXT_TO_MIME[ext] || 'image/jpeg';
        mediaBytes = imageBuffer.length;
        try {
          await fs.writeFile(path.join(mediaDir, mediaFile), imageBuffer);
        } catch {
          mediaFile = null;
          mediaBytes = 0;
        }
      }

      // Avoid duplicating giant base64 thumbnail inside JSON when we already saved the crisp media file
      const sanitizedData = {
        ...(data || {}),
        storageId: id,
        mediaUrl: mediaFile ? `/api/storage/media/${id}` : (data?.mediaUrl || null)
      };

      const record = {
        id,
        createdAt: now,
        updatedAt: now,
        mediaFile,
        mediaMimeType,
        mediaBytes,
        mediaUrl: mediaFile ? `/api/storage/media/${id}` : null,
        feedbackVerdict,
        chatHistory: Array.isArray(chatHistory) ? chatHistory : [],
        data: sanitizedData
      };

      await writeJsonAtomic(path.join(scansDir, `${id}.json`), record);

      const index = await loadIndex();
      const summary = buildScanIndexEntry(id, record, mediaFile, mediaMimeType, mediaBytes);
      index.unshift(summary);

      // Trim oldest scans beyond MAX_SCANS cleanly
      if (index.length > MAX_SCANS) {
        const evicted = index.splice(MAX_SCANS);
        for (const old of evicted) {
          await fs.rm(path.join(scansDir, `${old.id}.json`), { force: true }).catch(() => {});
          if (old.mediaFile) {
            await fs.rm(path.join(mediaDir, old.mediaFile), { force: true }).catch(() => {});
          }
        }
      }

      await writeJsonAtomic(scansIndexPath, index);
      return { id, summary, record };
    });
  }

  async function getScan(id) {
    if (!isValidId(id)) return null;
    const record = await readJsonSafe(path.join(scansDir, `${id}.json`), null);
    return record;
  }

  async function updateScan(id, updater) {
    if (!isValidId(id)) return null;
    return enqueue(async () => {
      const filePath = path.join(scansDir, `${id}.json`);
      const existing = await readJsonSafe(filePath, null);
      if (!existing) return null;

      const updated = typeof updater === 'function' ? updater(existing) : { ...existing, ...updater };
      updated.id = id;
      updated.updatedAt = new Date().toISOString();

      await writeJsonAtomic(filePath, updated);

      const index = await loadIndex();
      const newSummary = buildScanIndexEntry(id, updated, updated.mediaFile, updated.mediaMimeType, updated.mediaBytes);
      const pos = index.findIndex((x) => x.id === id);
      if (pos >= 0) index[pos] = newSummary;
      else index.unshift(newSummary);
      await writeJsonAtomic(scansIndexPath, index);

      return updated;
    });
  }

  async function appendChatTurn(id, userTurn, assistantTurn) {
    return updateScan(id, (existing) => {
      const history = Array.isArray(existing.chatHistory) ? [...existing.chatHistory] : [];
      if (userTurn) history.push({ ...userTurn, createdAt: new Date().toISOString() });
      if (assistantTurn) history.push({ ...assistantTurn, createdAt: new Date().toISOString() });
      return {
        ...existing,
        chatHistory: history.slice(-60)
      };
    });
  }

  async function getScanMedia(id) {
    if (!isValidId(id)) return null;
    const record = await getScan(id);
    if (!record?.mediaFile) return null;
    const safeBase = path.basename(record.mediaFile);
    const fullPath = path.join(mediaDir, safeBase);
    try {
      const buffer = await fs.readFile(fullPath);
      const ext = path.extname(safeBase).toLowerCase();
      return {
        buffer,
        mimeType: record.mediaMimeType || EXT_TO_MIME[ext] || 'image/jpeg',
        filename: record.data?.filename || safeBase
      };
    } catch {
      return null;
    }
  }

  async function listScans({ query = '', limit = 100 } = {}) {
    const index = await loadIndex();
    const q = String(query || '').trim().toLowerCase();
    const filtered = q
      ? index.filter((item) => {
          const hay = [
            item.filename,
            item.placeName,
            item.generalArea,
            item.countryCode,
            item.verdict,
            ...(item.brands || [])
          ].filter(Boolean).join(' ').toLowerCase();
          return hay.includes(q);
        })
      : index;

    return filtered.slice(0, Math.max(1, Math.min(300, Number(limit) || 100)));
  }

  async function deleteScan(id) {
    if (!isValidId(id)) return { deleted: false };
    return enqueue(async () => {
      const index = await loadIndex();
      const target = index.find((x) => x.id === id);
      const next = index.filter((x) => x.id !== id);
      const existed = next.length !== index.length;

      await fs.rm(path.join(scansDir, `${id}.json`), { force: true }).catch(() => {});
      if (target?.mediaFile) {
        await fs.rm(path.join(mediaDir, path.basename(target.mediaFile)), { force: true }).catch(() => {});
      }
      if (existed) {
        await writeJsonAtomic(scansIndexPath, next);
      }
      return { deleted: existed, remaining: next.length };
    });
  }

  async function clearScans(includeSearches = false) {
    return enqueue(async () => {
      const index = await loadIndex();
      for (const item of index) {
        await fs.rm(path.join(scansDir, `${item.id}.json`), { force: true }).catch(() => {});
        if (item.mediaFile) {
          await fs.rm(path.join(mediaDir, path.basename(item.mediaFile)), { force: true }).catch(() => {});
        }
      }
      await writeJsonAtomic(scansIndexPath, []);
      if (includeSearches) {
        await writeJsonAtomic(searchesPath, []);
      }
      return { cleared: index.length };
    });
  }

  async function saveSearch({ query, mode = 'search', topResult = null } = {}) {
    const cleanQ = String(query || '').trim();
    if (!cleanQ) return null;
    return enqueue(async () => {
      const list = await readJsonSafe(searchesPath, []);
      const arr = Array.isArray(list) ? list : [];
      const entry = {
        id: newId(),
        createdAt: new Date().toISOString(),
        query: cleanQ.slice(0, 200),
        mode,
        label: topResult?.displayName || topResult?.name || cleanQ,
        lat: typeof topResult?.lat === 'number' ? topResult.lat : null,
        lon: typeof topResult?.lon === 'number' ? topResult.lon : null,
        countryCode: topResult?.countryCode || null,
        flag: topResult?.flag || null
      };
      // Deduplicate consecutive identical search
      if (arr[0] && arr[0].query.toLowerCase() === entry.query.toLowerCase()) {
        arr[0] = entry;
      } else {
        arr.unshift(entry);
      }
      await writeJsonAtomic(searchesPath, arr.slice(0, MAX_SEARCHES));
      return entry;
    });
  }

  async function listSearches(limit = 50) {
    const list = await readJsonSafe(searchesPath, []);
    return (Array.isArray(list) ? list : []).slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
  }

  async function deleteSearch(id) {
    if (!isValidId(id)) return { deleted: false };
    return enqueue(async () => {
      const list = await readJsonSafe(searchesPath, []);
      const arr = Array.isArray(list) ? list : [];
      const next = arr.filter((s) => s.id !== id);
      const deleted = next.length !== arr.length;
      if (deleted) await writeJsonAtomic(searchesPath, next);
      return { deleted, remaining: next.length };
    });
  }

  async function computeDiskBytes(dirPath) {
    let total = 0;
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      for (const e of entries) {
        const p = path.join(dirPath, e.name);
        if (e.isDirectory()) {
          total += await computeDiskBytes(p);
        } else if (e.isFile()) {
          const st = await fs.stat(p).catch(() => null);
          if (st) total += st.size;
        }
      }
    } catch {
      // Directory may not exist yet
    }
    return total;
  }

  async function getSummary(trainingStats = null) {
    const [scans, searches, diskBytes] = await Promise.all([
      loadIndex(),
      listSearches(50),
      computeDiskBytes(dataDir)
    ]);

    const totalChats = scans.reduce((acc, s) => acc + (s.chatCount || 0), 0);
    const locatedScans = scans.filter((s) => s.hasLocation).length;

    return {
      storageReady: true,
      persistentVolume: Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR),
      totalScans: scans.length,
      locatedScans,
      totalChatMessages: totalChats,
      totalSearches: searches.length,
      totalTrainingLessons: trainingStats?.total ?? 0,
      diskBytes,
      recentScans: scans.slice(0, 60),
      recentSearches: searches.slice(0, 30)
    };
  }

  async function exportAll(trainingStats = null) {
    const [index, searches] = await Promise.all([loadIndex(), listSearches(MAX_SEARCHES)]);
    const fullScans = [];
    for (const item of index) {
      const rec = await getScan(item.id);
      if (rec) fullScans.push(rec);
    }
    return {
      exportedAt: new Date().toISOString(),
      version: 'geoforensics-vault-v1',
      counts: {
        scans: fullScans.length,
        searches: searches.length,
        trainingLessons: trainingStats?.total ?? 0
      },
      scans: fullScans,
      searches,
      training: trainingStats?.entries || []
    };
  }

  return {
    dataDir,
    saveScan,
    getScan,
    updateScan,
    appendChatTurn,
    getScanMedia,
    listScans,
    deleteScan,
    clearScans,
    saveSearch,
    listSearches,
    deleteSearch,
    getSummary,
    exportAll
  };
}
