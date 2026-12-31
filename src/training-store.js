import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', 'data', 'training-memory.json');
const MAX_ENTRIES = 250;

let fallbackMemory = [];

function resolveStorePath(customPath) {
  if (customPath) return customPath;
  if (process.env.TRAINING_DATA_PATH) return process.env.TRAINING_DATA_PATH;
  if (process.env.DATA_DIR) return path.join(process.env.DATA_DIR, 'training-memory.json');
  return DEFAULT_STORE_PATH;
}

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

export async function loadTrainingMemory(customPath = null) {
  const filePath = resolveStorePath(customPath);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return [];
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
    await fs.writeFile(filePath, JSON.stringify(trimmed, null, 2), 'utf8');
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
  return entry;
}

export async function deleteTrainingEntry(id, customPath = null) {
  const existing = await loadTrainingMemory(customPath);
  const filtered = existing.filter((e) => e.id !== id);
  const deleted = filtered.length !== existing.length;
  if (deleted) {
    await saveTrainingMemory(filtered, customPath);
  }
  return { deleted, count: filtered.length };
}

export async function getTrainingStats(customPath = null) {
  const entries = await loadTrainingMemory(customPath);
  let correct = 0;
  let imprecise = 0;
  let wrong = 0;
  for (const e of entries) {
    if (e.verdict === 'correct') correct++;
    else if (e.verdict === 'imprecise') imprecise++;
    else if (e.verdict === 'wrong') wrong++;
  }
  return {
    total: entries.length,
    correct,
    imprecise,
    wrong,
    entries: [...entries].reverse().slice(0, 50)
  };
}

/**
 * Retrieves the most relevant user-trained corrections & verified examples for the current scan
 * so the AI learns from past mistakes (e.g. Loughton vs Greenwich Sainsbury's!).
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

    // Strongest match: shared store brand (e.g. Sainsbury's, Tesco, Greggs)
    for (const b of (entry.brands || [])) {
      if (queryBrands.has(b.toLowerCase())) score += 6;
    }

    // Country match
    if (cc && (entry.actualCountryCode === cc || entry.predictedCountryCode === cc)) {
      score += 2.5;
    }

    // Keyword / architectural / signage overlap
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

    // Prioritize actionable corrections ('wrong' / 'imprecise' with actualPlace) slightly higher
    if ((entry.verdict === 'wrong' || entry.verdict === 'imprecise') && entry.actualPlace) {
      score += 2;
    }

    // Small recency bonus so latest user feedback stays top-of-mind even for general scans
    const recencyBonus = (idx / Math.max(1, entries.length)) * 0.8;
    return { entry, score: score + recencyBonus };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.entry);
}

export function formatTrainingLessonsForPrompt(lessons = []) {
  if (!Array.isArray(lessons) || lessons.length === 0) return '';

  const lines = lessons.map((l, i) => {
    const brandTag = l.brands?.length ? ` [Brands: ${l.brands.join(', ')}]` : '';
    const noteTag = l.userNote ? ` — User clue: "${l.userNote}"` : '';
    const coordTag = (typeof l.actualLat === 'number' && typeof l.actualLon === 'number')
      ? ` (${l.actualLat}, ${l.actualLon})`
      : '';

    if (l.verdict === 'wrong') {
      return `${i + 1}. [CORRECTION — DO NOT REPEAT MISTAKE]${brandTag} Previously misidentified as "${l.predictedPlace || 'unknown'}", ACTUALLY located at "${l.actualPlace || 'different location'}"${coordTag}.${noteTag}`;
    }
    if (l.verdict === 'imprecise') {
      return `${i + 1}. [PRECISION FEEDBACK]${brandTag} Area "${l.predictedPlace || 'unknown'}" was right region but too imprecise${l.actualPlace ? `; exact location was "${l.actualPlace}"${coordTag}` : ''}.${noteTag}`;
    }
    return `${i + 1}. [VERIFIED CORRECT]${brandTag} "${l.predictedPlace || l.actualPlace}" confirmed accurate by user.${noteTag}`;
  });

  return `USER-TRAINED MEMORY & PAST CORRECTIONS (Apply these learned lessons!):\n${lines.join('\n')}`;
}
