import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  loadOrCreateMasterKey,
  deriveScopedKey,
  encryptJson,
  decryptJson
} from './crypto-vault.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', 'data', 'training-memory.enc');
const MAX_ENTRIES = 250;
const TRAINING_AAD = 'geoforensics:ai-training-memory:v1';

let fallbackMemory = [];

function resolveStorePath(customPath) {
  if (customPath) return customPath;
  if (process.env.TRAINING_DATA_PATH) return process.env.TRAINING_DATA_PATH;
  if (process.env.DATA_DIR) return path.join(process.env.DATA_DIR, 'training-memory.enc');
  return DEFAULT_STORE_PATH;
}

async function getTrainingKey(filePath) {
  const dir = path.dirname(filePath);
  const masterKey = await loadOrCreateMasterKey(dir);
  return deriveScopedKey(masterKey, 'ai-training-memory');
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
 * Loads AES-256-GCM encrypted training lessons from disk.
 * Automatically migrates legacy unencrypted JSON if present.
 */
export async function loadTrainingMemory(customPath = null) {
  const filePath = resolveStorePath(customPath);
  try {
    const rawBuf = await fs.readFile(filePath);
    if (rawBuf.length >= 4 && rawBuf.subarray(0, 4).toString('ascii') === 'GFV1') {
      const key = await getTrainingKey(filePath);
      const parsed = decryptJson(rawBuf, key, TRAINING_AAD);
      return Array.isArray(parsed) ? parsed : [];
    }
    // Legacy plaintext migration support
    const parsed = JSON.parse(rawBuf.toString('utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return customPath ? [] : [...fallbackMemory];
  }
}

async function saveTrainingMemory(entries, customPath = null) {
  const trimmed = entries.slice(-MAX_ENTRIES);
  const filePath = resolveStorePath(customPath);
  if (!customPath) fallbackMemory = trimmed;

  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const key = await getTrainingKey(filePath);
    const encrypted = encryptJson(trimmed, key, TRAINING_AAD);
    const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fs.writeFile(tmp, encrypted, { mode: 0o600 });
    await fs.rename(tmp, filePath);
  } catch {
    // Graceful fallback to in-memory store on read-only filesystems
  }
  return trimmed;
}

export async function addTrainingFeedback(payload = {}, customPath = null) {
  const verdict = ['correct', 'imprecise', 'wrong'].includes(payload.verdict)
    ? payload.verdict
    : 'imprecise';

  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ownerId: payload.ownerId ? String(payload.ownerId).slice(0, 64) : null,
    createdAt: new Date().toISOString(),
    verdict,
    filename: String(payload.filename || 'photo').slice(0, 120),
    predictedPlace: String(payload.predictedPlace || '').trim().slice(0, 200) || null,
    predictedCountry: String(payload.predictedCountry || '').trim().slice(0, 80) || null,
    predictedCountryCode: String(payload.predictedCountryCode || '').trim().toUpperCase().slice(0, 2) || null,
    predictedLat: Number.isFinite(Number(payload.predictedLat)) ? Number(Number(payload.predictedLat).toFixed(6)) : null,
    predictedLon: Number.isFinite(Number(payload.predictedLon)) ? Number(Number(payload.predictedLon).toFixed(6)) : null,
    actualPlace: String(payload.actualPlace || '').trim().slice(0, 220) || null,
    actualCountry: String(payload.actualCountry || '').trim().slice(0, 80) || null,
    actualCountryCode: String(payload.actualCountryCode || '').trim().toUpperCase().slice(0, 2) || null,
    actualLat: Number.isFinite(Number(payload.actualLat)) ? Number(Number(payload.actualLat).toFixed(6)) : null,
    actualLon: Number.isFinite(Number(payload.actualLon)) ? Number(Number(payload.actualLon).toFixed(6)) : null,
    userNote: String(payload.userNote || '').trim().slice(0, 360) || null,
    brands: Array.isArray(payload.brands) ? payload.brands.map((b) => String(b).trim()).filter(Boolean).slice(0, 8) : [],
    detectedText: Array.isArray(payload.detectedText) ? payload.detectedText.map((t) => String(t).trim()).filter(Boolean).slice(0, 10) : [],
    architectureSummary: String(payload.architectureSummary || '').trim().slice(0, 260) || null,
    summary: String(payload.summary || '').trim().slice(0, 300) || null
  };

  const existing = await loadTrainingMemory(customPath);
  existing.push(entry);
  await saveTrainingMemory(existing, customPath);

  const { ownerId: _omit, ...publicEntry } = entry;
  return publicEntry;
}

/**
 * Deletes a training entry. When ownerId is provided, strictly enforces that users
 * can ONLY delete their own submitted training entries.
 */
export async function deleteTrainingEntry(id, customPath = null, ownerId = null) {
  const existing = await loadTrainingMemory(customPath);
  const filtered = existing.filter((e) => {
    if (e.id !== id) return true;
    if (ownerId && e.ownerId !== ownerId) return true;
    return false;
  });
  const deleted = filtered.length !== existing.length;
  if (deleted) {
    await saveTrainingMemory(filtered, customPath);
  }
  const visibleCount = ownerId
    ? filtered.filter((e) => e.ownerId === ownerId).length
    : filtered.length;
  return { deleted, count: visibleCount };
}

/**
 * Returns training stats. When ownerId is provided, ONLY returns that uploader's own
 * entries so other users can never see another person's filenames or private notes,
 * while aiGlobalTotal reflects how many anonymized lessons train the AI overall.
 */
export async function getTrainingStats(customPath = null, ownerId = null) {
  const allEntries = await loadTrainingMemory(customPath);
  const scoped = ownerId
    ? allEntries.filter((e) => e.ownerId === ownerId)
    : allEntries;

  let correct = 0;
  let imprecise = 0;
  let wrong = 0;
  for (const e of scoped) {
    if (e.verdict === 'correct') correct++;
    else if (e.verdict === 'imprecise') imprecise++;
    else if (e.verdict === 'wrong') wrong++;
  }
  return {
    encryptedAtRest: true,
    total: scoped.length,
    aiGlobalTotal: allEntries.length,
    correct,
    imprecise,
    wrong,
    entries: [...scoped].reverse().slice(0, 50).map(({ ownerId: _omit, ...pub }) => pub)
  };
}

/**
 * Retrieves anonymized geographic & visual correction lessons exclusively for the AI
 * being trained (never exposes uploader IDs, filenames, or raw photos).
 */
export async function retrieveRelevantTrainingMemory({
  brands = [],
  countryCode = null,
  textSnippets = [],
  summary = ''
} = {}, limit = 5, customPath = null) {
  const entries = await loadTrainingMemory(customPath);
  if (entries.length === 0) return [];

  const queryBrands = new Set(brands.map((b) => String(b).toLowerCase()));
  const queryTokens = new Set(tokenize([
    ...brands,
    ...textSnippets,
    summary
  ].join(' ')));
  const cc = countryCode ? String(countryCode).toUpperCase() : null;

  const scored = entries.map((entry, idx) => {
    let score = 0;

    for (const b of (entry.brands || [])) {
      if (queryBrands.has(b.toLowerCase())) score += 6;
    }

    if (cc && (entry.actualCountryCode === cc || entry.predictedCountryCode === cc)) {
      score += 2.5;
    }

    const entryTokens = tokenize([
      entry.predictedPlace,
      entry.actualPlace,
      entry.userNote,
      entry.architectureSummary,
      entry.summary,
      ...(entry.detectedText || [])
    ].filter(Boolean).join(' '));

    let tokenHits = 0;
    for (const t of entryTokens) {
      if (t.length >= 3 && queryTokens.has(t)) tokenHits++;
    }
    score += Math.min(6, tokenHits * 1.2);

    if ((entry.verdict === 'wrong' || entry.verdict === 'imprecise') && entry.actualPlace) {
      score += 2;
    }

    const recencyBonus = (idx / Math.max(1, entries.length)) * 0.8;
    return { entry, score: score + recencyBonus };
  });

  scored.sort((a, b) => b.score - a.score);

  // Count how many users collectively confirmed or corrected the same place so consensus carries extra weight!
  const placeVotes = new Map();
  for (const e of entries) {
    const key = String(e.actualPlace || e.predictedPlace || '').trim().toLowerCase();
    if (!key) continue;
    placeVotes.set(key, (placeVotes.get(key) || 0) + 1);
  }

  // Strip ownerId & filename so the AI & all other users receive strictly anonymized collective intelligence
  return scored.slice(0, limit).map(({ entry }) => {
    const voteKey = String(entry.actualPlace || entry.predictedPlace || '').trim().toLowerCase();
    return {
      id: entry.id,
      verdict: entry.verdict,
      predictedPlace: entry.predictedPlace,
      predictedCountryCode: entry.predictedCountryCode,
      predictedLat: entry.predictedLat,
      predictedLon: entry.predictedLon,
      actualPlace: entry.actualPlace,
      actualCountryCode: entry.actualCountryCode,
      actualLat: entry.actualLat,
      actualLon: entry.actualLon,
      userNote: entry.userNote,
      brands: entry.brands,
      architectureSummary: entry.architectureSummary,
      consensusCount: placeVotes.get(voteKey) || 1
    };
  });
}

export function formatTrainingLessonsForPrompt(lessons = []) {
  if (!Array.isArray(lessons) || lessons.length === 0) return '';

  const lines = lessons.map((l, i) => {
    const brandTag = l.brands?.length ? ` [Brands: ${l.brands.join(', ')}]` : '';
    const votesTag = l.consensusCount > 1 ? ` [Verified by ${l.consensusCount} user reports]` : '';
    const noteTag = l.userNote ? ` — Visual clue: "${l.userNote}"` : '';
    const coordTag = (typeof l.actualLat === 'number' && typeof l.actualLon === 'number')
      ? ` (${l.actualLat}, ${l.actualLon})`
      : '';

    if (l.verdict === 'wrong') {
      return `${i + 1}. [COLLECTIVE CORRECTION — DO NOT REPEAT MISTAKE]${brandTag}${votesTag} Previously misidentified as "${l.predictedPlace || 'unknown'}", ACTUALLY located at "${l.actualPlace || 'different location'}"${coordTag}.${noteTag}`;
    }
    if (l.verdict === 'imprecise') {
      return `${i + 1}. [COLLECTIVE PRECISION FEEDBACK]${brandTag}${votesTag} Area "${l.predictedPlace || 'unknown'}" was right region but too imprecise${l.actualPlace ? `; exact location was "${l.actualPlace}"${coordTag}` : ''}.${noteTag}`;
    }
    return `${i + 1}. [COLLECTIVE VERIFIED CORRECT]${brandTag}${votesTag} "${l.predictedPlace || l.actualPlace}" confirmed accurate.${noteTag}`;
  });

  return `SHARED COLLECTIVE AI TRAINING MEMORY (Learned from all users — apply these lessons!):\n${lines.join('\n')}`;
}
