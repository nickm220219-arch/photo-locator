import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  extractPhotoMetadata,
  parseCoordinateInput,
  buildCoordinateDetails
} from './extractor.js';
import { reverseGeocode, searchPlace } from './geocoder.js';
import {
  getSolarPosition,
  getLunarPosition,
  solveSolarCorridor,
  haversineKm
} from './astronomy.js';
import { getClueCatalog, deduceLocationFromClues } from './clue-deducer.js';
import {
  VISION_PROVIDERS,
  LIGHT_GEMINI_MODEL,
  detectConfiguredProvider,
  runForensicVisualPipeline,
  chatResearchWithLightGemini,
  testVisionConnection
} from './vision-locator.js';
import { queryPhoton } from './grounding.js';
import {
  addTrainingFeedback,
  deleteTrainingEntry,
  getTrainingStats
} from './training-store.js';
import {
  harvestPassiveKnowledgeForPlace,
  getPassiveLearningStats
} from './passive-learner.js';
import { createStorageVault } from './storage-vault.js';
import {
  OWNER_COOKIE_NAME,
  parseCookies,
  generateOwnerToken,
  isValidOwnerToken
} from './crypto-vault.js';
import {
  isLoopbackIp,
  securityHeadersMiddleware,
  createRateLimiter,
  accessCodeMiddleware
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const SAMPLES_DIR = path.join(PUBLIC_DIR, 'samples');

const SAMPLE_CATALOG = [
  { filename: 'london-big-ben.jpg', label: 'Big Ben, London (UK)' },
  { filename: 'tokyo-tower.jpg', label: 'Tokyo Tower, Tokyo (Japan)' },
  { filename: 'sydney-opera-house.jpg', label: 'Sydney Opera House (Australia)' },
  { filename: 'rio-christ-redeemer.jpg', label: 'Christ the Redeemer, Rio (Brazil)' }
];

function extractVisionOverride(req) {
  const provider = String(req.get('x-vision-provider') || req.body?.provider || '').trim().toLowerCase();
  // Block non-loopback cloud visitors from probing local Ollama unless explicitly permitted
  if (provider === 'ollama' && !isLoopbackIp(req.ip) && process.env.ALLOW_CLOUD_OLLAMA !== 'true') {
    const err = new Error('Local Ollama provider is disabled on public cloud servers. Use Gemini, OpenAI, or OpenRouter.');
    err.statusCode = 400;
    throw err;
  }
  return {
    provider,
    apiKey: req.get('x-vision-api-key') || req.body?.apiKey || '',
    model: req.get('x-vision-model') || req.body?.model || '',
    baseUrl: req.get('x-vision-base-url') || req.body?.baseUrl || ''
  };
}

function extractAnalysisDepth(req) {
  const raw = String(req.get('x-vision-depth') || req.body?.analysisDepth || 'deep').trim().toLowerCase();
  return raw === 'fast' ? 'fast' : 'deep';
}

function mergeGroundedAddress(address, candidate) {
  if (!address || !candidate?.grounding?.verified) return address;
  const g = candidate.grounding;
  const groundedStreet = [g.housenumber, g.street].filter(Boolean).join(' ') || null;
  return {
    ...address,
    landmark: g.matchedName || address.landmark,
    street: groundedStreet || address.street,
    postcode: g.postcode || address.postcode,
    displayName: g.matchedAddress && g.housenumber
      ? g.matchedAddress
      : address.displayName
  };
}

function buildAstronomy(lat, lon, takenAt) {
  const hasDate = Boolean(takenAt);
  const dateStr = takenAt || new Date().toISOString();

  if (typeof lat === 'number' && Number.isFinite(lat) && typeof lon === 'number' && Number.isFinite(lon)) {
    return {
      dateAssumed: !hasDate,
      solar: getSolarPosition(dateStr, lat, lon),
      lunar: getLunarPosition(dateStr, lat)
    };
  }

  if (hasDate) {
    return {
      dateAssumed: false,
      solar: null,
      lunar: getLunarPosition(dateStr, null)
    };
  }

  return null;
}

function safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function createApp(options = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '2mb' }));
  const vault = createStorageVault(options.dataDir || null);
  const trainingStorePath = options.trainingStorePath
    || (options.dataDir ? path.join(options.dataDir, 'training-memory.enc') : null);
  const passiveKnowledgePath = options.passiveKnowledgePath
    || (options.dataDir ? path.join(options.dataDir, 'passive-knowledge.enc') : null);
  const enablePassiveHarvest = options.enablePassiveHarvest !== false;

  // Per-browser cryptographic owner session (HttpOnly cookie + optional x-owner-token for API clients).
  // Runs before static & API routes so initial page load establishes ONE consistent owner cookie.
  app.use(async (req, res, next) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const headerToken = String(req.get('x-owner-token') || '').trim();
      let token = isValidOwnerToken(headerToken)
        ? headerToken
        : (isValidOwnerToken(cookies[OWNER_COOKIE_NAME]) ? cookies[OWNER_COOKIE_NAME] : null);

      if (!token) {
        token = generateOwnerToken();
        const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
        const parts = [
          `${OWNER_COOKIE_NAME}=${encodeURIComponent(token)}`,
          'Path=/',
          'HttpOnly',
          'SameSite=Lax',
          'Max-Age=31536000'
        ];
        if (isHttps) parts.push('Secure');
        res.append('Set-Cookie', parts.join('; '));
      }

      req.ownerId = await vault.resolveOwnerIdFromToken(token);
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use(express.static(PUBLIC_DIR));

  const apiLimiter = createRateLimiter({
    windowMs: Number(options.rateWindowMs) || 15 * 60 * 1000,
    max: () => Number(options.rateLimitMax ?? process.env.RATE_LIMIT_MAX ?? 180),
    message: 'API rate limit reached. Please wait a few minutes and try again.'
  });

  const scanLimiter = createRateLimiter({
    windowMs: Number(options.rateWindowMs) || 15 * 60 * 1000,
    max: () => Number(options.scanRateLimitMax ?? process.env.SCAN_RATE_LIMIT_MAX ?? 25),
    // Visitors supplying their own API key do not consume the server owner's AI quota
    skipFn: (req) => Boolean(String(req.get('x-vision-api-key') || '').trim()),
    message: 'Shared server scan quota reached for your IP. Wait 15 minutes or add your own free Gemini API key in AI Vision Settings.'
  });

  app.use('/api', apiLimiter, accessCodeMiddleware);

  const maxFileMb = Number(process.env.MAX_FILE_SIZE_MB) || 35;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileMb * 1024 * 1024,
      files: 80
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'international-photo-locator',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/config/vision', (req, res) => {
    const envProvider = detectConfiguredProvider();
    const allowOllama = isLoopbackIp(req.ip) || process.env.ALLOW_CLOUD_OLLAMA === 'true';
    const providers = Object.values(VISION_PROVIDERS).filter((p) => allowOllama || p.id !== 'ollama');
    res.json({
      providers,
      freeModeAlwaysAvailable: true,
      requiresAccessCode: Boolean(String(process.env.APP_ACCESS_CODE || '').trim()),
      envConfiguredProvider: envProvider
        ? {
            provider: envProvider.provider,
            label: envProvider.label,
            model: envProvider.model
          }
        : null
    });
  });

  app.post('/api/vision/test', async (req, res) => {
    try {
      const override = extractVisionOverride(req);
      const result = await testVisionConnection(override);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'Invalid provider configuration' });
    }
  });

  app.get('/api/learning/status', async (req, res) => {
    const [trainingStats, passiveStats] = await Promise.all([
      getTrainingStats(trainingStorePath, req.ownerId),
      getPassiveLearningStats(passiveKnowledgePath)
    ]);
    res.json({
      collectiveTrainingActive: true,
      communityLessons: trainingStats.aiGlobalTotal || 0,
      yourLessons: trainingStats.total || 0,
      passiveSpotsLearned: passiveStats.totalLearnedSpots || 0,
      googleStreetViewApiEnabled: passiveStats.googleStreetViewApiEnabled,
      recentLearnedSpots: passiveStats.recentSpots || []
    });
  });

  app.get('/api/training', async (req, res) => {
    const [stats, passiveStats] = await Promise.all([
      getTrainingStats(trainingStorePath, req.ownerId),
      getPassiveLearningStats(passiveKnowledgePath)
    ]);
    res.json({
      ...stats,
      passiveSpotsLearned: passiveStats.totalLearnedSpots || 0,
      googleStreetViewApiEnabled: passiveStats.googleStreetViewApiEnabled
    });
  });

  app.post('/api/training/feedback', async (req, res) => {
    try {
      const body = req.body || {};
      if (!['correct', 'imprecise', 'wrong'].includes(body.verdict)) {
        return res.status(400).json({ error: 'verdict must be "correct", "imprecise", or "wrong".' });
      }

      let actualLat = body.actualLat;
      let actualLon = body.actualLon;
      let actualCountry = body.actualCountry || null;
      let actualCountryCode = body.actualCountryCode || null;

      // Auto-resolve user's corrected place name to real coordinates so future scans learn the exact spot!
      if (body.actualPlace && (!Number.isFinite(Number(actualLat)) || !Number.isFinite(Number(actualLon)))) {
        const hits = await queryPhoton(String(body.actualPlace).trim(), body.predictedLat ?? null, body.predictedLon ?? null);
        if (hits[0]) {
          actualLat = hits[0].lat;
          actualLon = hits[0].lon;
          actualCountry = actualCountry || hits[0].country || null;
          actualCountryCode = actualCountryCode || hits[0].countryCode || null;
        }
      }

      const entry = await addTrainingFeedback({
        ...body,
        ownerId: req.ownerId,
        actualLat,
        actualLon,
        actualCountry,
        actualCountryCode
      }, trainingStorePath);
      if (body.storageId) {
        await vault.updateScan(req.ownerId, String(body.storageId), (existing) => ({
          ...existing,
          feedbackVerdict: body.verdict
        })).catch(() => {});
      }

      // Passively harvest street-level architecture, OSM shops/streets, Wikimedia photos & Google Street View metadata
      // for the confirmed or corrected place so ALL users benefit on future scans!
      const learnLat = Number.isFinite(Number(actualLat)) ? Number(actualLat) : (body.verdict === 'correct' && Number.isFinite(Number(body.predictedLat)) ? Number(body.predictedLat) : null);
      const learnLon = Number.isFinite(Number(actualLon)) ? Number(actualLon) : (body.verdict === 'correct' && Number.isFinite(Number(body.predictedLon)) ? Number(body.predictedLon) : null);
      if (enablePassiveHarvest && learnLat !== null && learnLon !== null) {
        harvestPassiveKnowledgeForPlace({
          placeName: body.actualPlace || body.predictedPlace || 'User-Trained Location',
          country: actualCountry || body.predictedCountry || null,
          countryCode: actualCountryCode || body.predictedCountryCode || null,
          lat: learnLat,
          lon: learnLon,
          brands: Array.isArray(body.brands) ? body.brands : [],
          visualClues: [body.userNote, body.architectureSummary].filter(Boolean),
          source: 'user_training',
          customPath: passiveKnowledgePath
        }).catch(() => {});
      }

      const stats = await getTrainingStats(trainingStorePath, req.ownerId);
      res.json({ ok: true, entry, stats });
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Could not save training feedback' });
    }
  });

  app.delete('/api/training/:id', async (req, res) => {
    const result = await deleteTrainingEntry(req.params.id, trainingStorePath, req.ownerId);
    const stats = await getTrainingStats(trainingStorePath, req.ownerId);
    res.json({ ok: result.deleted, stats });
  });

  // Encrypted Private Storage Vault endpoints (strictly scoped to req.ownerId!)
  app.get('/api/storage/summary', async (req, res) => {
    const trainingStats = await getTrainingStats(trainingStorePath, req.ownerId);
    const summary = await vault.getSummary(req.ownerId, trainingStats);
    res.json(summary);
  });

  app.get('/api/storage/scans', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Number(req.query.limit) || 100;
    const scans = await vault.listScans(req.ownerId, { query, limit });
    res.json({ count: scans.length, scans });
  });

  app.get('/api/storage/scans/:id', async (req, res) => {
    const record = await vault.getScan(req.ownerId, req.params.id);
    if (!record) return res.status(404).json({ error: 'Saved scan not found.' });
    const { ownerId: _omitOwner, ...publicRec } = record;
    res.json(publicRec);
  });

  app.get('/api/storage/media/:id', async (req, res) => {
    const media = await vault.getScanMedia(req.ownerId, req.params.id);
    if (!media) return res.status(404).json({ error: 'Stored media not found.' });
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Cookie');
    res.send(media.buffer);
  });

  app.delete('/api/storage/scans/:id', async (req, res) => {
    const result = await vault.deleteScan(req.ownerId, req.params.id);
    const trainingStats = await getTrainingStats(trainingStorePath, req.ownerId);
    const summary = await vault.getSummary(req.ownerId, trainingStats);
    res.json({ ok: result.deleted, summary });
  });

  app.delete('/api/storage/scans', async (req, res) => {
    const includeSearches = req.query.scope === 'all';
    const result = await vault.clearScans(req.ownerId, includeSearches);
    const trainingStats = await getTrainingStats(trainingStorePath, req.ownerId);
    const summary = await vault.getSummary(req.ownerId, trainingStats);
    res.json({ ok: true, ...result, summary });
  });

  app.get('/api/storage/searches', async (req, res) => {
    const searches = await vault.listSearches(req.ownerId, Number(req.query.limit) || 50);
    res.json({ count: searches.length, searches });
  });

  app.delete('/api/storage/searches/:id', async (req, res) => {
    const result = await vault.deleteSearch(req.ownerId, req.params.id);
    res.json({ ok: result.deleted, remaining: result.remaining });
  });

  app.get('/api/storage/export', async (req, res) => {
    const trainingStats = await getTrainingStats(trainingStorePath, req.ownerId);
    const bundle = await vault.exportAll(req.ownerId, trainingStats);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="geoforensics-private-backup.json"');
    res.send(JSON.stringify(bundle, null, 2));
  });

  app.post('/api/chat-research', scanLimiter, upload.single('photo'), async (req, res) => {
    try {
      const message = String(req.body?.message || '').trim();
      if (!message) {
        return res.status(400).json({ error: 'Please provide a message to research.' });
      }
      const storageId = String(req.body?.storageId || '').trim() || null;
      const override = extractVisionOverride(req);
      const history = safeJsonParse(req.body?.history, []) || [];
      let photoAnalysis = safeJsonParse(req.body?.photoAnalysis, null);
      let photoImage = req.file
        ? { buffer: req.file.buffer, mimeType: req.file.mimetype || 'image/jpeg' }
        : null;

      // Only decrypt & reload the stored photo if it belongs to THIS uploader (req.ownerId)!
      if (storageId) {
        if (!photoImage) {
          const storedMedia = await vault.getScanMedia(req.ownerId, storageId);
          if (storedMedia) {
            photoImage = { buffer: storedMedia.buffer, mimeType: storedMedia.mimeType };
          }
        }
        if (!photoAnalysis || Object.keys(photoAnalysis).length === 0) {
          const saved = await vault.getScan(req.ownerId, storageId);
          if (saved?.data?.vision) photoAnalysis = saved.data.vision;
        }
      }

      const result = await chatResearchWithLightGemini({
        message,
        history,
        photoImage,
        photoAnalysis,
        overrideConfig: {
          ...override,
          lightModel: req.body?.lightModel || LIGHT_GEMINI_MODEL
        },
        trainingStorePath,
        passiveKnowledgePath
      });

      // Persist the conversation turn encrypted inside this uploader's scan record
      if (storageId) {
        await vault.appendChatTurn(
          req.ownerId,
          storageId,
          { role: 'user', text: message },
          {
            role: 'assistant',
            text: result.reply,
            model: result.model,
            suggestedLocations: result.suggestedLocations || [],
            webHits: result.webHits || []
          }
        ).catch(() => {});
      }

      res.json(result);
    } catch (err) {
      const status = Number(err?.statusCode) || 400;
      res.status(status).json({ error: err?.message || 'Light Gemini research failed' });
    }
  });

  app.get('/api/clues/catalog', (_req, res) => {
    res.json(getClueCatalog());
  });

  app.post('/api/clues/deduce', (req, res) => {
    const clueIds = Array.isArray(req.body?.clueIds) ? req.body.clueIds : [];
    const matches = deduceLocationFromClues(clueIds);
    res.json({ count: matches.length, matches });
  });

  app.post('/api/astronomy/solve', (req, res) => {
    const {
      date,
      observedSunAzimuth,
      observedShadowBearing,
      observedSunElevation,
      toleranceDeg
    } = req.body || {};

    const toNumOrNull = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const result = solveSolarCorridor({
      date: date || new Date().toISOString(),
      observedSunAzimuth: toNumOrNull(observedSunAzimuth),
      observedShadowBearing: toNumOrNull(observedShadowBearing),
      observedSunElevation: toNumOrNull(observedSunElevation),
      toleranceDeg: toNumOrNull(toleranceDeg) ?? 12
    });

    res.json(result);
  });

  app.get('/api/samples', async (_req, res) => {
    try {
      const files = await fs.readdir(SAMPLES_DIR);
      const fileSet = new Set(files);
      const samples = SAMPLE_CATALOG
        .filter((s) => fileSet.has(s.filename))
        .map((s) => ({
          ...s,
          url: `/samples/${s.filename}`
        }));
      res.json({ samples });
    } catch {
      res.json({ samples: [] });
    }
  });

  app.post('/api/visual-analyze', scanLimiter, upload.any(), async (req, res) => {
    try {
      const allFiles = Array.isArray(req.files) ? req.files : [];
      const primary = allFiles.find((f) => f.fieldname === 'photo') || allFiles[0];
      const storageId = String(req.body?.storageId || '').trim() || null;

      let primaryImage = primary
        ? { buffer: primary.buffer, mimeType: primary.mimetype || 'image/jpeg' }
        : null;
      if (!primaryImage && storageId) {
        const storedMedia = await vault.getScanMedia(req.ownerId, storageId);
        if (storedMedia) {
          primaryImage = { buffer: storedMedia.buffer, mimeType: storedMedia.mimeType };
        }
      }
      if (!primaryImage) {
        return res.status(400).json({ error: 'Please upload an image under the "photo" field.' });
      }
      const extraFiles = allFiles.filter((f) => f !== primary && f.fieldname === 'extraFrames');

      const override = extractVisionOverride(req);
      const analysisDepth = extractAnalysisDepth(req);
      const context = safeJsonParse(req.body?.context, {}) || {};

      const vision = await runForensicVisualPipeline({
        primaryImage,
        extraImages: extraFiles.map((f) => ({ buffer: f.buffer, mimeType: f.mimetype || 'image/jpeg' })),
        filename: primary?.originalname || context?.filename || 'photo.jpg',
        ocrText: context?.localVisual?.ocrText || req.body?.ocrText || '',
        contextMetadata: context,
        overrideConfig: override,
        analysisDepth,
        trainingStorePath,
        passiveKnowledgePath
      });

      let address = null;
      const top = vision.candidates?.[0];
      if (top && typeof top.lat === 'number' && typeof top.lon === 'number') {
        const rawAddr = await reverseGeocode(top.lat, top.lon);
        address = mergeGroundedAddress(rawAddr, top);
        if (enablePassiveHarvest && (top.grounding?.verified || (top.confidence || 0) >= 0.8)) {
          harvestPassiveKnowledgeForPlace({
            placeName: top.placeName || address?.displayName,
            city: top.city || address?.city || null,
            country: top.country || address?.country || null,
            countryCode: top.countryCode || address?.countryCode || null,
            lat: top.lat,
            lon: top.lon,
            brands: (vision.matchedBrands || []).map((b) => b.name),
            visualClues: [vision.architecture?.regionalStyle, vision.architecture?.brickAndMasonry].filter(Boolean),
            source: 'visual_scan',
            customPath: passiveKnowledgePath
          }).catch(() => {});
        }
      }

      if (storageId) {
        await vault.updateScan(req.ownerId, storageId, (existing) => {
          const nextData = {
            ...(existing.data || {}),
            vision,
            visionError: null
          };
          if (!nextData.hasLocation && address) {
            nextData.address = address;
            nextData.locationSource = 'ai_vision';
          } else if (nextData.hasLocation && vision?.candidates?.[0]) {
            nextData.locationSource = 'both';
          }
          return { ...existing, data: nextData };
        }).catch(() => {});
      }

      res.json({ vision, address, storageId });
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Visual analysis failed' });
    }
  });

  app.post('/api/analyze', scanLimiter, upload.any(), async (req, res, next) => {
    try {
      const allFiles = Array.isArray(req.files) ? req.files : [];
      const files = allFiles.filter((f) => f.fieldname === 'photos');
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please upload at least one image file under the "photos" field.' });
      }

      const visualScan = String(req.body?.visualScan || 'auto').toLowerCase();
      const analysisDepth = extractAnalysisDepth(req);
      const localVisualList = safeJsonParse(req.body?.localVisualMeta, []);
      const visionOverride = extractVisionOverride(req);
      const activeProvider = detectConfiguredProvider(visionOverride);

      const results = [];
      let locatedCount = 0;

      // Process sequentially to respect Nominatim rate limiting
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        const extraFiles = allFiles.filter((f) => f.fieldname === `extraFrames_${idx}`);
        const localVisual = Array.isArray(localVisualList) ? (localVisualList[idx] || null) : null;
        const isVideoKeyframe = localVisual?.mediaType === 'video';

        const meta = isVideoKeyframe
          ? {
              filename: localVisual.originalFilename || file.originalname,
              mimeType: localVisual.originalMimeType || 'video/mp4',
              sizeBytes: localVisual.originalSizeBytes || file.buffer.length,
              hasLocation: false,
              coordSource: null,
              nullIslandWarning: false,
              coordinates: null,
              altitude: null,
              direction: null,
              accuracy: null,
              timestamp: { takenAt: null, offset: null, gpsDate: null, gpsTime: null },
              camera: { make: null, model: null, lens: null, focalLength: null, aperture: null, exposureTime: null, iso: null, software: null, width: null, height: null },
              metadataHints: null,
              thumbnailDataUrl: null,
              diagnostic: `Extracted ${1 + extraFiles.length} video keyframes for multi-frame forensic visual geolocation.`
            }
          : await extractPhotoMetadata(file.buffer, file.originalname, file.mimetype);

        let address = null;
        if (meta.hasLocation && meta.coordinates) {
          locatedCount++;
          address = await reverseGeocode(meta.coordinates.lat, meta.coordinates.lon);
        }

        let astronomy = buildAstronomy(
          meta.coordinates?.lat ?? null,
          meta.coordinates?.lon ?? null,
          meta.timestamp?.takenAt ?? null
        );

        let vision = null;
        let visionError = null;
        let exifVsAiDistanceKm = null;
        let locationSource = meta.hasLocation ? 'exif' : 'none';

        const shouldRunVision = (
          visualScan === 'always' || (visualScan === 'auto' && !meta.hasLocation)
        );

        if (shouldRunVision) {
          try {
            // Blind visual scan: never leak EXIF GPS coordinates into the AI prompt
            const nonGpsContext = {
              mediaType: isVideoKeyframe ? 'video' : 'photo',
              timestamp: meta.timestamp?.takenAt || null,
              camera: [meta.camera?.make, meta.camera?.model].filter(Boolean).join(' ') || null,
              direction: meta.direction ? `${meta.direction.degrees}° ${meta.direction.cardinal}` : null,
              hints: meta.metadataHints || null,
              localVisual: localVisual || null
            };
            vision = await runForensicVisualPipeline({
              primaryImage: { buffer: file.buffer, mimeType: file.mimetype || 'image/jpeg' },
              extraImages: extraFiles.map((f) => ({ buffer: f.buffer, mimeType: f.mimetype || 'image/jpeg' })),
              filename: meta.filename,
              ocrText: localVisual?.ocrText || '',
              contextMetadata: nonGpsContext,
              overrideConfig: visionOverride,
              analysisDepth,
              trainingStorePath,
              passiveKnowledgePath
            });

            const top = vision.candidates?.[0];
            if (top && typeof top.lat === 'number' && typeof top.lon === 'number') {
              if (meta.hasLocation && meta.coordinates) {
                exifVsAiDistanceKm = haversineKm(
                  meta.coordinates.lat,
                  meta.coordinates.lon,
                  top.lat,
                  top.lon
                );
                locationSource = 'both';
              } else {
                locationSource = 'ai_vision';
                locatedCount++;
                const rawAddr = await reverseGeocode(top.lat, top.lon);
                address = mergeGroundedAddress(rawAddr, top);
                astronomy = buildAstronomy(top.lat, top.lon, meta.timestamp?.takenAt ?? null);
              }
            }
          } catch (err) {
            visionError = err?.message || 'AI visual analysis failed';
          }
        }

        const itemResult = {
          ...meta,
          address,
          astronomy,
          localVisual,
          vision,
          visionError,
          exifVsAiDistanceKm,
          locationSource
        };

        // Automatically encrypt & persist every scan strictly under this uploader's private key
        if (String(req.body?.saveToStorage || 'true').toLowerCase() !== 'false') {
          try {
            const saved = await vault.saveScan(req.ownerId, {
              data: itemResult,
              imageBuffer: file.buffer,
              imageMimeType: file.mimetype || 'image/jpeg'
            });
            itemResult.storageId = saved.id;
            itemResult.mediaUrl = saved.summary.mediaUrl;
            itemResult.encrypted = true;
          } catch {
            // Keep scan response working even if disk is temporarily unavailable
          }
        }

        // Passively learn street-level map/architecture facts in the background for high-confidence / EXIF spots
        if (enablePassiveHarvest) {
          const topAi = vision?.candidates?.[0];
          const pLat = meta.coordinates?.lat ?? (topAi && (topAi.grounding?.verified || (topAi.confidence || 0) >= 0.8) ? topAi.lat : null);
          const pLon = meta.coordinates?.lon ?? (topAi && (topAi.grounding?.verified || (topAi.confidence || 0) >= 0.8) ? topAi.lon : null);
          if (typeof pLat === 'number' && typeof pLon === 'number') {
            harvestPassiveKnowledgeForPlace({
              placeName: address?.landmark || topAi?.placeName || address?.city || address?.displayName || 'Verified Location',
              city: address?.city || topAi?.city || null,
              country: address?.country || topAi?.country || null,
              countryCode: address?.countryCode || topAi?.countryCode || null,
              lat: pLat,
              lon: pLon,
              brands: (vision?.matchedBrands || []).map((b) => b.name),
              visualClues: [vision?.architecture?.regionalStyle, vision?.architecture?.brickAndMasonry].filter(Boolean),
              source: meta.hasLocation ? 'exif_scan' : 'ai_scan',
              customPath: passiveKnowledgePath
            }).catch(() => {});
          }
        }

        results.push(itemResult);
      }

      res.json({
        count: results.length,
        locatedCount,
        results
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reverse', async (req, res, next) => {
    try {
      let lat;
      let lon;

      if (typeof req.query.q === 'string' && req.query.q.trim()) {
        const parsed = parseCoordinateInput(req.query.q);
        if (!parsed) {
          return res.status(400).json({ error: 'Could not parse coordinates. Try decimal (e.g., 35.6586, 139.7454) or DMS format.' });
        }
        lat = parsed.lat;
        lon = parsed.lon;
      } else {
        lat = Number(req.query.lat);
        lon = Number(req.query.lon);
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        return res.status(400).json({ error: 'Provide valid lat (-90..90) and lon (-180..180), or q=<coordinates>.' });
      }

      const coordinates = buildCoordinateDetails(lat, lon);
      const address = await reverseGeocode(coordinates.lat, coordinates.lon);
      res.json({ coordinates, address });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/search', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        return res.status(400).json({ error: 'Provide a query parameter ?q=' });
      }

      const coords = parseCoordinateInput(q);
      if (coords) {
        const coordinates = buildCoordinateDetails(coords.lat, coords.lon);
        const address = await reverseGeocode(coordinates.lat, coordinates.lon);
        await vault.saveSearch(req.ownerId, {
          query: q,
          mode: 'coordinates',
          topResult: {
            displayName: address?.displayName || q,
            lat: coordinates.lat,
            lon: coordinates.lon,
            countryCode: address?.countryCode || null,
            flag: address?.flag || null
          }
        }).catch(() => {});
        return res.json({
          mode: 'coordinates',
          query: q,
          coordinates,
          address
        });
      }

      const results = await searchPlace(q);
      if (results.length > 0) {
        await vault.saveSearch(req.ownerId, {
          query: q,
          mode: 'search',
          topResult: results[0]
        }).catch(() => {});
      }
      return res.json({
        mode: 'search',
        query: q,
        results
      });
    } catch (err) {
      next(err);
    }
  });

  // Global error handler (including Multer limit errors)
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    const status = Number(err?.statusCode) || 500;
    res.status(status).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}

async function loadDotEnv(envPath) {
  try {
    const content = await fs.readFile(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Optional .env file — ignore if absent
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  await loadDotEnv(path.join(PROJECT_ROOT, '.env'));
  const port = Number(process.env.PORT) || 3456;
  // Bind 0.0.0.0 by default so cloud containers/PaaS load balancers AND local 127.0.0.1 both work
  const host = process.env.HOST || '0.0.0.0';
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`International Photo Locator running on http://${host}:${port} (local: http://127.0.0.1:${port})`);
  });
}
