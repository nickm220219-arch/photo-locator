import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  loadOrCreateMasterKey,
  deriveOwnerId,
  deriveScopedKey,
  encryptBuffer,
  decryptBuffer,
  encryptJson,
  decryptJson
} from './crypto-vault.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_SCANS_PER_OWNER = 300;
const MAX_SEARCHES_PER_OWNER = 200;
const MAX_MEDIA_BYTES = 12 * 1024 * 1024;

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/tiff'
]);

export function resolveDataDir(customDir = null) {
  return customDir || process.env.DATA_DIR || path.resolve(__dirname, '..', 'data');
}

function isValidId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}

function isValidOwnerId(ownerId) {
  return typeof ownerId === 'string' && /^[a-f0-9]{16,64}$/i.test(ownerId);
}

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
}

async function writeBufferAtomic(filePath, buf) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.writeFile(tmp, buf, { mode: 0o600 });
  await fs.rename(tmp, filePath);
}

function buildScanIndexEntry(id, record, hasEncryptedMedia = false, mediaMimeType = null, mediaBytes = 0) {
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
  const mediaAvailable = Boolean(hasEncryptedMedia || record.hasEncryptedMedia);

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
    hasEncryptedMedia: mediaAvailable,
    mediaMimeType: mediaMimeType || record.mediaMimeType || null,
    mediaBytes: mediaBytes || record.mediaBytes || 0,
    mediaUrl: mediaAvailable ? `/api/storage/media/${id}` : null
  };
}

/**
 * Encrypted, Per-Owner Private Storage Vault (AES-256-GCM at rest).
 * Every user's uploaded photos, forensic reports, chat threads, and searches are:
 *   1. Strictly partitioned inside owners/<ownerId>/ (derived via HMAC from their HttpOnly session cookie)
 *   2. Encrypted with a unique HKDF-derived per-owner AES-256-GCM key + record-bound AAD
 *   3. Accessible ONLY to the person who uploaded them (other visitors get 404 & cannot decrypt)
 */
export function createStorageVault(customDir = null) {
  const dataDir = resolveDataDir(customDir);
  const ownersRoot = path.join(dataDir, 'owners');

  let masterKeyPromise = null;
  function getMasterKey() {
    if (!masterKeyPromise) {
      masterKeyPromise = loadOrCreateMasterKey(dataDir);
    }
    return masterKeyPromise;
  }

  // Per-owner write serialization to avoid concurrent encrypted index updates
  const ownerChains = new Map();
  const enqueueOwner = (ownerId, fn) => {
    const prev = ownerChains.get(ownerId) || Promise.resolve();
    const next = prev.then(fn, fn);
    ownerChains.set(ownerId, next.catch(() => {}));
    return next;
  };

  async function resolveOwnerIdFromToken(rawToken) {
    const masterKey = await getMasterKey();
    return deriveOwnerId(masterKey, rawToken);
  }

  async function getOwnerKey(ownerId) {
    if (!isValidOwnerId(ownerId)) {
      throw new Error('Invalid owner identity');
    }
    const masterKey = await getMasterKey();
    return deriveScopedKey(masterKey, `owner:${ownerId}`);
  }

  function ownerPaths(ownerId) {
    if (!isValidOwnerId(ownerId)) throw new Error('Invalid owner identity');
    const base = path.join(ownersRoot, ownerId);
    return {
      base,
      scansDir: path.join(base, 'scans'),
      mediaDir: path.join(base, 'media'),
      scansIndexPath: path.join(base, 'scans-index.enc'),
      searchesPath: path.join(base, 'searches.enc')
    };
  }

  async function readEncryptedJson(filePath, key, aad, fallback) {
    try {
      const raw = await fs.readFile(filePath);
      return decryptJson(raw, key, aad);
    } catch {
      return fallback;
    }
  }

  async function loadOwnerIndex(ownerId, key) {
    const p = ownerPaths(ownerId);
    const list = await readEncryptedJson(p.scansIndexPath, key, `${ownerId}:scans-index`, []);
    return Array.isArray(list) ? list : [];
  }

  async function saveScan(ownerId, { data, imageBuffer = null, imageMimeType = 'image/jpeg', chatHistory = [], feedbackVerdict = null } = {}) {
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      await fs.mkdir(p.scansDir, { recursive: true });
      await fs.mkdir(p.mediaDir, { recursive: true });

      const id = newId();
      const now = new Date().toISOString();

      let hasEncryptedMedia = false;
      let mediaMimeType = null;
      let mediaBytes = 0;

      if (Buffer.isBuffer(imageBuffer) && imageBuffer.length > 0 && imageBuffer.length <= MAX_MEDIA_BYTES) {
        const cleanMime = String(imageMimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();
        mediaMimeType = ALLOWED_MIME.has(cleanMime) ? (cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime) : 'image/jpeg';
        mediaBytes = imageBuffer.length;
        try {
          const encMedia = encryptBuffer(imageBuffer, key, `${ownerId}:media:${id}`);
          await writeBufferAtomic(path.join(p.mediaDir, `${id}.enc`), encMedia);
          hasEncryptedMedia = true;
        } catch {
          hasEncryptedMedia = false;
          mediaBytes = 0;
        }
      }

      const sanitizedData = {
        ...(data || {}),
        storageId: id,
        mediaUrl: hasEncryptedMedia ? `/api/storage/media/${id}` : (data?.mediaUrl || null),
        encrypted: true
      };

      const record = {
        id,
        ownerId,
        encrypted: true,
        cipher: 'aes-256-gcm',
        createdAt: now,
        updatedAt: now,
        hasEncryptedMedia,
        mediaMimeType,
        mediaBytes,
        mediaUrl: hasEncryptedMedia ? `/api/storage/media/${id}` : null,
        feedbackVerdict,
        chatHistory: Array.isArray(chatHistory) ? chatHistory : [],
        data: sanitizedData
      };

      const encRecord = encryptJson(record, key, `${ownerId}:scan:${id}`);
      await writeBufferAtomic(path.join(p.scansDir, `${id}.enc`), encRecord);

      const index = await loadOwnerIndex(ownerId, key);
      const summary = buildScanIndexEntry(id, record, hasEncryptedMedia, mediaMimeType, mediaBytes);
      index.unshift(summary);

      if (index.length > MAX_SCANS_PER_OWNER) {
        const evicted = index.splice(MAX_SCANS_PER_OWNER);
        for (const old of evicted) {
          await fs.rm(path.join(p.scansDir, `${old.id}.enc`), { force: true }).catch(() => {});
          await fs.rm(path.join(p.mediaDir, `${old.id}.enc`), { force: true }).catch(() => {});
        }
      }

      await writeBufferAtomic(p.scansIndexPath, encryptJson(index, key, `${ownerId}:scans-index`));
      return { id, summary, record };
    });
  }

  async function getScan(ownerId, id) {
    if (!isValidOwnerId(ownerId) || !isValidId(id)) return null;
    const key = await getOwnerKey(ownerId);
    const p = ownerPaths(ownerId);
    const rec = await readEncryptedJson(path.join(p.scansDir, `${id}.enc`), key, `${ownerId}:scan:${id}`, null);
    if (!rec || rec.ownerId !== ownerId) return null;
    return rec;
  }

  async function updateScan(ownerId, id, updater) {
    if (!isValidOwnerId(ownerId) || !isValidId(id)) return null;
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      const filePath = path.join(p.scansDir, `${id}.enc`);
      const existing = await readEncryptedJson(filePath, key, `${ownerId}:scan:${id}`, null);
      if (!existing || existing.ownerId !== ownerId) return null;

      const updated = typeof updater === 'function' ? updater(existing) : { ...existing, ...updater };
      updated.id = id;
      updated.ownerId = ownerId;
      updated.encrypted = true;
      updated.cipher = 'aes-256-gcm';
      updated.updatedAt = new Date().toISOString();

      await writeBufferAtomic(filePath, encryptJson(updated, key, `${ownerId}:scan:${id}`));

      const index = await loadOwnerIndex(ownerId, key);
      const newSummary = buildScanIndexEntry(id, updated, updated.hasEncryptedMedia, updated.mediaMimeType, updated.mediaBytes);
      const pos = index.findIndex((x) => x.id === id);
      if (pos >= 0) index[pos] = newSummary;
      else index.unshift(newSummary);
      await writeBufferAtomic(p.scansIndexPath, encryptJson(index, key, `${ownerId}:scans-index`));

      return updated;
    });
  }

  async function appendChatTurn(ownerId, id, userTurn, assistantTurn) {
    return updateScan(ownerId, id, (existing) => {
      const history = Array.isArray(existing.chatHistory) ? [...existing.chatHistory] : [];
      if (userTurn) history.push({ ...userTurn, createdAt: new Date().toISOString() });
      if (assistantTurn) history.push({ ...assistantTurn, createdAt: new Date().toISOString() });
      return {
        ...existing,
        chatHistory: history.slice(-60)
      };
    });
  }

  async function getScanMedia(ownerId, id) {
    if (!isValidOwnerId(ownerId) || !isValidId(id)) return null;
    const record = await getScan(ownerId, id);
    if (!record?.hasEncryptedMedia) return null;
    const key = await getOwnerKey(ownerId);
    const p = ownerPaths(ownerId);
    try {
      const encBuf = await fs.readFile(path.join(p.mediaDir, `${id}.enc`));
      const plainBuf = decryptBuffer(encBuf, key, `${ownerId}:media:${id}`);
      return {
        buffer: plainBuf,
        mimeType: record.mediaMimeType || 'image/jpeg',
        filename: record.data?.filename || `${id}.jpg`
      };
    } catch {
      return null;
    }
  }

  async function listScans(ownerId, { query = '', limit = 100 } = {}) {
    if (!isValidOwnerId(ownerId)) return [];
    const key = await getOwnerKey(ownerId);
    const index = await loadOwnerIndex(ownerId, key);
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

  async function deleteScan(ownerId, id) {
    if (!isValidOwnerId(ownerId) || !isValidId(id)) return { deleted: false };
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      const index = await loadOwnerIndex(ownerId, key);
      const next = index.filter((x) => x.id !== id);
      const existed = next.length !== index.length;

      await fs.rm(path.join(p.scansDir, `${id}.enc`), { force: true }).catch(() => {});
      await fs.rm(path.join(p.mediaDir, `${id}.enc`), { force: true }).catch(() => {});
      if (existed) {
        await writeBufferAtomic(p.scansIndexPath, encryptJson(next, key, `${ownerId}:scans-index`));
      }
      return { deleted: existed, remaining: next.length };
    });
  }

  async function clearScans(ownerId, includeSearches = false) {
    if (!isValidOwnerId(ownerId)) return { cleared: 0 };
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      const index = await loadOwnerIndex(ownerId, key);
      for (const item of index) {
        await fs.rm(path.join(p.scansDir, `${item.id}.enc`), { force: true }).catch(() => {});
        await fs.rm(path.join(p.mediaDir, `${item.id}.enc`), { force: true }).catch(() => {});
      }
      await writeBufferAtomic(p.scansIndexPath, encryptJson([], key, `${ownerId}:scans-index`));
      if (includeSearches) {
        await writeBufferAtomic(p.searchesPath, encryptJson([], key, `${ownerId}:searches`));
      }
      return { cleared: index.length };
    });
  }

  async function saveSearch(ownerId, { query, mode = 'search', topResult = null } = {}) {
    const cleanQ = String(query || '').trim();
    if (!cleanQ || !isValidOwnerId(ownerId)) return null;
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      const list = await readEncryptedJson(p.searchesPath, key, `${ownerId}:searches`, []);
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
      if (arr[0] && arr[0].query.toLowerCase() === entry.query.toLowerCase()) {
        arr[0] = entry;
      } else {
        arr.unshift(entry);
      }
      await writeBufferAtomic(p.searchesPath, encryptJson(arr.slice(0, MAX_SEARCHES_PER_OWNER), key, `${ownerId}:searches`));
      return entry;
    });
  }

  async function listSearches(ownerId, limit = 50) {
    if (!isValidOwnerId(ownerId)) return [];
    const key = await getOwnerKey(ownerId);
    const p = ownerPaths(ownerId);
    const list = await readEncryptedJson(p.searchesPath, key, `${ownerId}:searches`, []);
    return (Array.isArray(list) ? list : []).slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
  }

  async function deleteSearch(ownerId, id) {
    if (!isValidOwnerId(ownerId) || !isValidId(id)) return { deleted: false };
    return enqueueOwner(ownerId, async () => {
      const key = await getOwnerKey(ownerId);
      const p = ownerPaths(ownerId);
      const list = await readEncryptedJson(p.searchesPath, key, `${ownerId}:searches`, []);
      const arr = Array.isArray(list) ? list : [];
      const next = arr.filter((s) => s.id !== id);
      const deleted = next.length !== arr.length;
      if (deleted) {
        await writeBufferAtomic(p.searchesPath, encryptJson(next, key, `${ownerId}:searches`));
      }
      return { deleted, remaining: next.length };
    });
  }

  async function computeDiskBytes(dirPath) {
    let total = 0;
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dirPath, e.name);
        if (e.isDirectory()) {
          total += await computeDiskBytes(full);
        } else if (e.isFile()) {
          const st = await fs.stat(full).catch(() => null);
          if (st) total += st.size;
        }
      }
    } catch {
      // Directory not created yet for this owner
    }
    return total;
  }

  async function getSummary(ownerId, trainingStats = null) {
    if (!isValidOwnerId(ownerId)) {
      return {
        storageReady: true,
        encryptedAtRest: true,
        cipher: 'AES-256-GCM',
        scope: 'private_uploader_only',
        persistentVolume: Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR),
        totalScans: 0,
        locatedScans: 0,
        totalChatMessages: 0,
        totalSearches: 0,
        totalTrainingLessons: 0,
        diskBytes: 0,
        recentScans: [],
        recentSearches: []
      };
    }
    const key = await getOwnerKey(ownerId);
    const p = ownerPaths(ownerId);
    const [scans, searches, diskBytes] = await Promise.all([
      loadOwnerIndex(ownerId, key),
      listSearches(ownerId, 50),
      computeDiskBytes(p.base)
    ]);

    const totalChats = scans.reduce((acc, s) => acc + (s.chatCount || 0), 0);
    const locatedScans = scans.filter((s) => s.hasLocation).length;

    return {
      storageReady: true,
      encryptedAtRest: true,
      cipher: 'AES-256-GCM',
      scope: 'private_uploader_only',
      persistentVolume: Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR),
      totalScans: scans.length,
      locatedScans,
      totalChatMessages: totalChats,
      totalSearches: searches.length,
      totalTrainingLessons: trainingStats?.total ?? 0,
      aiGlobalTrainingLessons: trainingStats?.aiGlobalTotal ?? trainingStats?.total ?? 0,
      diskBytes,
      recentScans: scans.slice(0, 60),
      recentSearches: searches.slice(0, 30)
    };
  }

  async function exportAll(ownerId, trainingStats = null) {
    if (!isValidOwnerId(ownerId)) return null;
    const key = await getOwnerKey(ownerId);
    const [index, searches] = await Promise.all([
      loadOwnerIndex(ownerId, key),
      listSearches(ownerId, MAX_SEARCHES_PER_OWNER)
    ]);
    const fullScans = [];
    for (const item of index) {
      const rec = await getScan(ownerId, item.id);
      if (rec) {
        const { ownerId: _omitOwner, ...publicRec } = rec;
        fullScans.push(publicRec);
      }
    }
    return {
      exportedAt: new Date().toISOString(),
      version: 'geoforensics-private-vault-v2',
      encryptionAtRest: 'AES-256-GCM (per-uploader isolated key)',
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
    resolveOwnerIdFromToken,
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
