const VISION_STORAGE_KEY = 'ipl_vision_settings_v2';

const PROVIDER_DEFAULTS = {
  gemini: { label: 'Gemini', model: 'gemini-3-flash-preview', requiresKey: true, baseUrl: '' },
  free: { label: 'Free Mode ($0)', model: 'open-web-forensics-free', requiresKey: false, baseUrl: '' },
  openai: { label: 'OpenAI', model: 'gpt-4o-mini', requiresKey: true, baseUrl: '' },
  openrouter: { label: 'OpenRouter', model: 'google/gemini-2.5-flash', requiresKey: true, baseUrl: '' },
  ollama: { label: 'Ollama', model: 'llama3.2-vision', requiresKey: false, baseUrl: 'http://127.0.0.1:11434' }
};

const state = {
  items: [],
  selectedId: null,
  searchMarker: null,
  solverLayer: null,
  clueLayer: null,
  similarLayer: null,
  altCandidatesLayer: null,
  selectedClueIds: new Set(),
  nextId: 1,
  envVisionProvider: null,
  requiresAccessCode: false,
  trainingStats: { total: 0, correct: 0, imprecise: 0, wrong: 0, entries: [] },
  storageSummary: { totalScans: 0, totalChatMessages: 0, totalSearches: 0, totalTrainingLessons: 0, diskBytes: 0, recentScans: [], recentSearches: [] },
  vaultTab: 'scans',
  clueCatalogById: new Map(),
  lastClueMatches: [],
  standaloneChatHistory: [],
  mapVisible: false,
  visionSettings: loadVisionSettings()
};

function loadVisionSettings() {
  try {
    const raw = localStorage.getItem(VISION_STORAGE_KEY) || localStorage.getItem('ipl_vision_settings_v1');
    if (!raw) {
      return {
        provider: 'gemini',
        apiKey: '',
        model: 'gemini-3-flash-preview',
        baseUrl: 'http://127.0.0.1:11434',
        depth: 'deep',
        alwaysScan: false,
        accessCode: ''
      };
    }
    const parsed = JSON.parse(raw);
    const provider = parsed.provider || 'gemini';
    let model = parsed.model || PROVIDER_DEFAULTS[provider]?.model || 'gemini-3-flash-preview';
    if (provider === 'gemini' && model === 'gemini-2.5-flash') {
      model = 'gemini-3-flash-preview';
    }
    return {
      provider,
      apiKey: parsed.apiKey || '',
      model,
      baseUrl: parsed.baseUrl || 'http://127.0.0.1:11434',
      depth: parsed.depth === 'fast' ? 'fast' : 'deep',
      alwaysScan: Boolean(parsed.alwaysScan),
      accessCode: parsed.accessCode || ''
    };
  } catch {
    return {
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-3-flash-preview',
      baseUrl: 'http://127.0.0.1:11434',
      depth: 'deep',
      alwaysScan: false,
      accessCode: ''
    };
  }
}

function saveVisionSettings() {
  localStorage.setItem(VISION_STORAGE_KEY, JSON.stringify(state.visionSettings));
  updateVisionButtonUI();
}

function getActiveVisionConfig() {
  const s = state.visionSettings;
  const spec = PROVIDER_DEFAULTS[s.provider];
  if (s.provider === 'free') {
    return {
      provider: 'free',
      label: 'Free Mode ($0)',
      apiKey: '',
      model: 'open-web-forensics-free',
      baseUrl: '',
      depth: 'fast',
      alwaysScan: s.alwaysScan
    };
  }
  if (spec && (!spec.requiresKey || s.apiKey.trim())) {
    return {
      provider: s.provider,
      label: spec.label,
      apiKey: s.apiKey.trim(),
      model: s.model.trim() || spec.model,
      baseUrl: s.baseUrl.trim() || spec.baseUrl,
      depth: s.depth || 'deep',
      alwaysScan: s.alwaysScan
    };
  }
  if (state.envVisionProvider) {
    return {
      provider: state.envVisionProvider.provider,
      label: state.envVisionProvider.label,
      apiKey: '',
      model: state.envVisionProvider.model,
      baseUrl: '',
      depth: s.depth || 'deep',
      alwaysScan: s.alwaysScan
    };
  }
  // Always available even with zero API keys or subscriptions!
  return {
    provider: 'free',
    label: 'Free Mode ($0)',
    apiKey: '',
    model: 'open-web-forensics-free',
    baseUrl: '',
    depth: 'fast',
    alwaysScan: s.alwaysScan
  };
}

function buildAccessHeaders() {
  const code = String(state.visionSettings.accessCode || '').trim();
  return code ? { 'x-access-code': code } : {};
}

function buildVisionHeaders(override = null) {
  const baseHeaders = {
    'x-vision-depth': (override?.depth || state.visionSettings.depth || 'deep'),
    ...buildAccessHeaders()
  };
  if (override?.accessCode) {
    baseHeaders['x-access-code'] = override.accessCode;
  }
  if (!override) {
    if (state.visionSettings.provider === 'free') {
      return { ...baseHeaders, 'x-vision-provider': 'free' };
    }
    const hasCustomBrowserConfig = Boolean(state.visionSettings.apiKey.trim()) || state.visionSettings.provider === 'ollama';
    if (!hasCustomBrowserConfig && state.envVisionProvider) {
      return baseHeaders;
    }
    if (!hasCustomBrowserConfig && !state.envVisionProvider) {
      return { ...baseHeaders, 'x-vision-provider': 'free' };
    }
  }
  const cfg = override || state.visionSettings;
  const headers = { ...baseHeaders };
  if (cfg.provider) headers['x-vision-provider'] = cfg.provider;
  if (cfg.apiKey) headers['x-vision-api-key'] = cfg.apiKey;
  if (cfg.model) headers['x-vision-model'] = cfg.model;
  if (cfg.baseUrl && cfg.provider === 'ollama') headers['x-vision-base-url'] = cfg.baseUrl;
  return headers;
}

// Elements
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const loadSamplesBtn = document.getElementById('load-samples-btn');
const clearAllBtn = document.getElementById('clear-all-btn');
const statusBanner = document.getElementById('status-banner');
const photoList = document.getElementById('photo-list');
const photoCount = document.getElementById('photo-count');
const locatedSummary = document.getElementById('located-summary');
const inspector = document.getElementById('inspector');
const inspectorContent = document.getElementById('inspector-content');
const closeInspectorBtn = document.getElementById('close-inspector-btn');
const exportJsonBtn = document.getElementById('export-json-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');
const fitAllBtn = document.getElementById('fit-all-btn');
const clearOverlaysBtn = document.getElementById('clear-overlays-btn');
const clearSearchBtn = document.getElementById('clear-search-btn');
const mapLegend = document.getElementById('map-legend');
const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const searchResultsDrawer = document.getElementById('search-results-drawer');
const searchResultsList = document.getElementById('search-results-list');
const searchResultsTitle = document.getElementById('search-results-title');
const closeSearchDrawer = document.getElementById('close-search-drawer');

// Lightbox, Storage Vault & Training Modals
const lightboxModal = document.getElementById('lightbox-modal');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxCaption = document.getElementById('lightbox-caption');
const closeLightboxBtn = document.getElementById('close-lightbox-btn');
const storageModalBtn = document.getElementById('storage-modal-btn');
const storageCountEl = document.getElementById('storage-count');
const storageModal = document.getElementById('storage-modal');
const closeStorageModal = document.getElementById('close-storage-modal');
const storageStatsBar = document.getElementById('storage-stats-bar');
const storageSearchInput = document.getElementById('storage-search-input');
const storageRestoreAllBtn = document.getElementById('storage-restore-all-btn');
const storageBackupBtn = document.getElementById('storage-backup-btn');
const storageClearBtn = document.getElementById('storage-clear-btn');
const vaultTabScans = document.getElementById('vault-tab-scans');
const vaultTabSearches = document.getElementById('vault-tab-searches');
const storageEntriesList = document.getElementById('storage-entries-list');
const trainingModalBtn = document.getElementById('training-modal-btn');
const trainingCountEl = document.getElementById('training-count');
const trainingModal = document.getElementById('training-modal');
const closeTrainingModal = document.getElementById('close-training-modal');
const trainingStatsBar = document.getElementById('training-stats-bar');
const trainingEntriesList = document.getElementById('training-entries-list');

// Tabs
const tabPhotos = document.getElementById('tab-photos');
const tabClues = document.getElementById('tab-clues');
const panelPhotos = document.getElementById('panel-photos');
const panelClues = document.getElementById('panel-clues');

// Solver & Clues
const solverDate = document.getElementById('solver-date');
const solverMode = document.getElementById('solver-mode');
const solverBearing = document.getElementById('solver-bearing');
const solverBearingLabel = document.getElementById('solver-bearing-label');
const solverElevation = document.getElementById('solver-elevation');
const solverTolerance = document.getElementById('solver-tolerance');
const runSolverBtn = document.getElementById('run-solver-btn');
const clearSolverBtn = document.getElementById('clear-solver-btn');
const usePhotoTimeBtn = document.getElementById('use-photo-time-btn');
const solverStatus = document.getElementById('solver-status');
const resetCluesBtn = document.getElementById('reset-clues-btn');
const clueCategories = document.getElementById('clue-categories');
const clueMatchesBox = document.getElementById('clue-matches-box');
const clueMatchesCount = document.getElementById('clue-matches-count');
const clueMatchesList = document.getElementById('clue-matches-list');

// Vision Modal
const visionSettingsBtn = document.getElementById('vision-settings-btn');
const visionStatusDot = document.getElementById('vision-status-dot');
const visionBtnLabel = document.getElementById('vision-btn-label');
const visionModal = document.getElementById('vision-modal');
const closeVisionModal = document.getElementById('close-vision-modal');
const visionProviderSelect = document.getElementById('vision-provider-select');
const visionAccessCodeField = document.getElementById('vision-access-code-field');
const visionAccessCodeInput = document.getElementById('vision-access-code');
const visionKeyField = document.getElementById('vision-key-field');
const visionApiKey = document.getElementById('vision-api-key');
const visionModelInput = document.getElementById('vision-model-input');
const visionDepthSelect = document.getElementById('vision-depth-select');
const visionBaseUrlField = document.getElementById('vision-baseurl-field');
const visionBaseUrl = document.getElementById('vision-base-url');
const visionAlwaysScan = document.getElementById('vision-always-scan');
const visionTestStatus = document.getElementById('vision-test-status');
const visionTestBtn = document.getElementById('vision-test-btn');
const visionSaveBtn = document.getElementById('vision-save-btn');
const visionClearBtn = document.getElementById('vision-clear-btn');

// Map Reveal, Always-On Chat Drawer, Manual Clue Adjustment & Mobile Quick Nav
const hideMapBtn = document.getElementById('hide-map-btn');
const mapPanelEl = document.getElementById('map-panel');
const sidebarPanelEl = document.getElementById('sidebar-panel');
const mobileQuickNav = document.getElementById('mobile-quick-nav');
const inspectorAdjustCluesBtn = document.getElementById('inspector-adjust-clues-btn');
const manualActivePhotoBadge = document.getElementById('manual-active-photo-badge');
const manualClueNotesInput = document.getElementById('manual-clue-notes');
const applyManualCluesAiBtn = document.getElementById('apply-manual-clues-ai-btn');
const plotManualCluesMapBtn = document.getElementById('plot-manual-clues-map-btn');
const globalChatOpenBtn = document.getElementById('global-chat-open-btn');
const heroOpenChatBtn = document.getElementById('hero-open-chat-btn');
const floatingChatFab = document.getElementById('floating-chat-fab');
const globalChatDrawer = document.getElementById('global-chat-drawer');
const closeGlobalChatBtn = document.getElementById('close-global-chat-btn');
const globalChatClearBtn = document.getElementById('global-chat-clear-btn');
const globalChatContextPill = document.getElementById('global-chat-context-pill');
const globalChatMessages = document.getElementById('global-chat-messages');
const globalChatForm = document.getElementById('global-chat-form');
const globalChatInput = document.getElementById('global-chat-input');
const globalChatSend = document.getElementById('global-chat-send');

// Initialize Leaflet map with Satellite Hybrid as the ALWAYS-ON default base layer
const satelliteImageryLayer = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics'
  }
);

const satelliteLabelsOverlay = L.tileLayer(
  'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 19,
    opacity: 0.92,
    attribution: 'Labels &copy; Esri'
  }
);

const satelliteHybridLayer = L.layerGroup([satelliteImageryLayer, satelliteLabelsOverlay]);

const satelliteCleanLayer = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri'
  }
);

const cartoLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  maxZoom: 20,
  attribution: '&copy; OpenStreetMap &copy; CARTO'
});

const darkMapLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
  maxZoom: 20,
  attribution: '&copy; OpenStreetMap &copy; CARTO'
});

const map = L.map('map', {
  center: [25, 4],
  zoom: 2,
  layers: [satelliteHybridLayer]
});

L.control.layers({
  '🛰️ Satellite Hybrid': satelliteHybridLayer,
  '🛰️ Satellite Clean': satelliteCleanLayer,
  '🗺️ Street Map': cartoLayer,
  '🌑 Dark Map': darkMapLayer
}, {}, { position: 'topright' }).addTo(map);

function revealWorkspaceMap() {
  if (!state.mapVisible || document.body.classList.contains('map-hidden')) {
    state.mapVisible = true;
    document.body.classList.remove('map-hidden');
    mobileQuickNav?.classList.remove('hidden');
    setTimeout(() => map.invalidateSize(), 60);
    setTimeout(() => map.invalidateSize(), 260);
  }
}

function hideWorkspaceMap() {
  state.mapVisible = false;
  document.body.classList.add('map-hidden');
  mobileQuickNav?.classList.add('hidden');
}

function switchToPhotosTab() {
  tabPhotos.classList.add('active');
  tabPhotos.setAttribute('aria-selected', 'true');
  tabClues.classList.remove('active');
  tabClues.setAttribute('aria-selected', 'false');
  panelPhotos.classList.remove('hidden');
  panelClues.classList.add('hidden');
}

function switchToCluesTab() {
  tabClues.classList.add('active');
  tabClues.setAttribute('aria-selected', 'true');
  tabPhotos.classList.remove('active');
  tabPhotos.setAttribute('aria-selected', 'false');
  panelClues.classList.remove('hidden');
  panelPhotos.classList.add('hidden');
}

state.solverLayer = L.layerGroup().addTo(map);
state.clueLayer = L.layerGroup().addTo(map);
state.similarLayer = L.layerGroup().addTo(map);
state.altCandidatesLayer = L.layerGroup().addTo(map);

solverDate.value = new Date().toISOString().slice(0, 16);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function bearingToCardinal(deg) {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function showStatus(msg, type = 'info') {
  statusBanner.textContent = msg;
  statusBanner.classList.remove('hidden', 'error', 'success', 'loading');
  if (type === 'error') statusBanner.classList.add('error');
  else if (type === 'success') statusBanner.classList.add('success');
  else if (type === 'loading') statusBanner.classList.add('loading');
}

function hideStatus() {
  statusBanner.classList.add('hidden');
}

function openLightbox(src, caption = '') {
  if (!src) return;
  lightboxImg.src = src;
  lightboxCaption.textContent = caption;
  lightboxModal.classList.remove('hidden');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRadius(radiusKm) {
  if (!Number.isFinite(radiusKm)) return '';
  return radiusKm < 1 ? `±${Math.round(radiusKm * 1000)} m` : `±${radiusKm} km`;
}

function destinationPoint(lat, lon, bearingDeg, distanceMeters = 320) {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dr = distanceMeters / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dr) + Math.cos(lat1) * Math.sin(dr) * Math.cos(brng)
  );
  const lon2 = lon1 + Math.atan2(
    Math.sin(brng) * Math.sin(dr) * Math.cos(lat1),
    Math.cos(dr) - Math.sin(lat1) * Math.sin(lat2)
  );
  return [(lat2 * 180) / Math.PI, (lon2 * 180) / Math.PI];
}

/**
 * Measures pixel edge sharpness (0-100) + lighting/palette AND locates the top 2 highest-detail
 * regions in the frame (signs, store logos, license plates, architectural edges) for 1:1 zoom crops!
 */
function analyzeDrawablePixelsAndDetailZones(drawable, srcWidth, srcHeight) {
  const sampleW = 144;
  const sampleH = Math.max(48, Math.round((srcHeight / Math.max(1, srcWidth)) * sampleW));
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleW;
  sampleCanvas.height = sampleH;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.drawImage(drawable, 0, 0, sampleW, sampleH);
  const { data } = sCtx.getImageData(0, 0, sampleW, sampleH);

  const lums = new Float32Array(sampleW * sampleH);
  let totalLum = 0;
  let totalWarmth = 0;
  let leftLum = 0;
  let rightLum = 0;
  let skyCount = 0;
  let vegCount = 0;
  let brickCount = 0;
  let stoneCount = 0;
  let waterCount = 0;

  let bestHotspot = { x: sampleW / 2, y: sampleH / 4, lum: -1 };
  const totalPixels = sampleW * sampleH;
  const upperLimitY = Math.floor(sampleH * 0.55);

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const idx = y * sampleW + x;
      const i = idx * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lums[idx] = lum;
      totalLum += lum;
      totalWarmth += (r - b);
      if (x < sampleW / 2) leftLum += lum;
      else rightLum += lum;

      if (y < upperLimitY && lum > bestHotspot.lum) {
        bestHotspot = { x, y, lum };
      }

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;

      if (y < sampleH * 0.6 && b > r + 15 && b > g - 10 && lum > 110) skyCount++;
      else if (y >= sampleH * 0.45 && b > r + 22 && b >= g - 5 && lum <= 145) waterCount++;
      else if (g > r + 10 && g > b + 12 && sat > 0.18) vegCount++;
      else if (r > g + 16 && r > b + 28 && g > b && sat > 0.22 && lum > 50 && lum < 215) brickCount++;
      else if (sat < 0.14 && lum > 65 && lum < 205) stoneCount++;
    }
  }

  // Compute Sobel/gradient edge energy & score a 3x3 detail grid for smart logo/text zoom crops
  const gridEnergy = new Float64Array(9);
  const gridCounts = new Uint32Array(9);
  let totalEdgeEnergy = 0;
  let edgePixels = 0;

  for (let y = 1; y < sampleH - 1; y++) {
    const gyIdx = Math.min(2, Math.floor((y / sampleH) * 3));
    for (let x = 1; x < sampleW - 1; x++) {
      const gxIdx = Math.min(2, Math.floor((x / sampleW) * 3));
      const idx = y * sampleW + x;
      const dx = Math.abs(lums[idx + 1] - lums[idx - 1]);
      const dy = Math.abs(lums[idx + sampleW] - lums[idx - sampleW]);
      const mag = dx + dy;
      totalEdgeEnergy += mag;
      edgePixels++;
      const cell = gyIdx * 3 + gxIdx;
      gridEnergy[cell] += mag;
      gridCounts[cell]++;
    }
  }

  const meanEdge = edgePixels > 0 ? totalEdgeEnergy / edgePixels : 0;
  const sharpnessScore = Math.max(5, Math.min(99, Math.round(meanEdge * 2.3)));

  // Rank 3x3 cells by edge density (favoring upper & middle rows where shop fascias, logos & street signs appear)
  const rankedCells = [];
  for (let c = 0; c < 9; c++) {
    const row = Math.floor(c / 3);
    const weight = row === 2 ? 0.82 : 1.08;
    const avg = gridCounts[c] > 0 ? (gridEnergy[c] / gridCounts[c]) * weight : 0;
    rankedCells.push({ cell: c, row, col: c % 3, score: avg });
  }
  rankedCells.sort((a, b) => b.score - a.score);

  const avgLum = totalLum / totalPixels;
  const avgWarmth = totalWarmth / totalPixels;

  let lighting;
  if (avgLum < 52) lighting = 'Night / Low Light';
  else if (avgLum < 90 && avgWarmth < 0) lighting = 'Dusk / Blue Hour';
  else if (avgWarmth > 22 && avgLum >= 75 && avgLum <= 185) lighting = 'Golden Hour / Warm Light';
  else if (avgLum > 140) lighting = 'Bright Daylight';
  else lighting = 'Overcast / Soft Light';

  const hxRatio = bestHotspot.x / sampleW;
  let hotspotHorizontal = 'Center';
  if (hxRatio < 0.22) hotspotHorizontal = 'Far Left';
  else if (hxRatio < 0.42) hotspotHorizontal = 'Center-Left';
  else if (hxRatio > 0.78) hotspotHorizontal = 'Far Right';
  else if (hxRatio > 0.58) hotspotHorizontal = 'Center-Right';

  const hyPct = Math.round((bestHotspot.y / sampleH) * 100);
  const lrDiff = (leftLum - rightLum) / (totalPixels / 2);
  let shadowFall = 'Balanced / diffuse';
  if (lrDiff > 12) shadowFall = 'Brighter on Left → shadows fall Right';
  else if (lrDiff < -12) shadowFall = 'Brighter on Right → shadows fall Left';

  const pct = (c) => Math.round((c / totalPixels) * 100);

  return {
    localVisual: {
      lighting,
      avgBrightness: Math.round(avgLum),
      sharpnessScore,
      autoSharpenedCrops: sharpnessScore < 40,
      lightHotspot: `${hotspotHorizontal} (${hyPct}% from top)`,
      shadowFall,
      palette: {
        skyPct: pct(skyCount),
        vegetationPct: pct(vegCount),
        brickWarmPct: pct(brickCount),
        stoneConcretePct: pct(stoneCount),
        waterPct: pct(waterCount)
      }
    },
    sharpnessScore,
    topCells: rankedCells.slice(0, 2)
  };
}

/**
 * Applies a subtle 3x3 unsharp clarity convolution on soft crops so faint store logos & street numbers pop for OCR.
 */
function applyUnsharpClarity(ctx, w, h, amount = 0.42) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const copy = new Uint8ClampedArray(src);
  const rowStride = w * 4;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * rowStride + x * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const neighbors = (
          copy[i - 4 + c]
          + copy[i + 4 + c]
          + copy[i - rowStride + c]
          + copy[i + rowStride + c]
        ) * 0.25;
        src[i + c] = Math.max(0, Math.min(255, Math.round(center + (center - neighbors) * amount * 2.2)));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

function cropDrawableToBlob(drawable, sx, sy, sw, sh, maxDim = 1800, quality = 0.94, sharpen = false) {
  // Never upscale (prevents blurry interpolation); preserve true 1:1 native pixels up to maxDim
  const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = dw;
  c.height = dh;
  const ctx = c.getContext('2d', { willReadFrequently: sharpen });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawable, sx, sy, sw, sh, 0, 0, dw, dh);

  if (sharpen && dw <= 1500 && dh <= 1500) {
    applyUnsharpClarity(ctx, dw, dh, 0.42);
  }
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}

/**
 * High-clarity anti-blur image analyzer:
 * - Preserves original lossless file when <= 20 MB
 * - Extracts 1:1 native-pixel zoom crops centered on the highest-detail logo/signage regions
 * - Auto-sharpens soft detail crops for crisp store-logo & street-number recognition
 */
async function analyzeImagePixelsLocally(file) {
  if (!file || !file.type.startsWith('image/') || /heic|heif|tiff/i.test(file.type)) {
    return { localVisual: null, resizedBlob: null, extraBlobs: [] };
  }

  let objectUrl = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });

    const { localVisual, sharpnessScore, topCells } = analyzeDrawablePixelsAndDetailZones(img, img.width, img.height);
    const needsClarityBoost = sharpnessScore < 40;

    // Only create a resized primary blob if original file is huge (> 18 MB); otherwise keep untouched original pixels!
    const resizedBlob = file.size > 18 * 1024 * 1024
      ? await cropDrawableToBlob(img, 0, 0, img.width, img.height, 3072, 0.95, false)
      : null;

    const extraBlobs = [];
    if (Math.max(img.width, img.height) >= 550) {
      const cropPromises = topCells.map((cell) => {
        const cw = Math.round(img.width * 0.56);
        const ch = Math.round(img.height * 0.52);
        const centerX = ((cell.col + 0.5) / 3) * img.width;
        const centerY = ((cell.row + 0.5) / 3) * img.height;
        const sx = Math.max(0, Math.min(img.width - cw, Math.round(centerX - cw / 2)));
        const sy = Math.max(0, Math.min(img.height - ch, Math.round(centerY - ch / 2)));
        return cropDrawableToBlob(img, sx, sy, cw, ch, 1500, 0.95, needsClarityBoost);
      });
      const blobs = await Promise.all(cropPromises);
      for (const b of blobs) {
        if (b) extraBlobs.push(b);
      }
    }

    return { localVisual, resizedBlob, extraBlobs };
  } catch {
    return { localVisual: null, resizedBlob: null, extraBlobs: [] };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Anti-blur video keyframe extractor:
 * Tests 2 sub-timestamps around each keyframe slot and keeps the sharpest frame to eliminate motion blur!
 */
async function extractVideoKeyframes(file) {
  let objectUrl = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode video file in browser.'));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4;
    const fractions = [0.1, 0.36, 0.63, 0.88];
    const blobs = [];
    const framePreviews = [];
    let localVisual = null;

    const seekTo = (t) => new Promise((resolve) => {
      const clamped = Math.min(Math.max(0, t), Math.max(0, duration - 0.04));
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = clamped;
    });

    for (let i = 0; i < fractions.length; i++) {
      const baseTime = duration * fractions[i];
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;

      // Sample baseTime and baseTime + 0.14s, keeping whichever frame has higher sharpness!
      await seekTo(baseTime);
      const analysisA = analyzeDrawablePixelsAndDetailZones(video, vw, vh);
      let chosenBlob = await cropDrawableToBlob(video, 0, 0, vw, vh, 2400, 0.94, analysisA.sharpnessScore < 38);
      let chosenAnalysis = analysisA;

      if (duration > 1.2 && baseTime + 0.15 < duration - 0.05) {
        await seekTo(baseTime + 0.15);
        const analysisB = analyzeDrawablePixelsAndDetailZones(video, vw, vh);
        if (analysisB.sharpnessScore > analysisA.sharpnessScore + 4) {
          chosenBlob = await cropDrawableToBlob(video, 0, 0, vw, vh, 2400, 0.94, analysisB.sharpnessScore < 38);
          chosenAnalysis = analysisB;
        }
      }

      if (i === 0) {
        localVisual = {
          ...chosenAnalysis.localVisual,
          mediaType: 'video',
          originalFilename: file.name,
          originalMimeType: file.type || 'video/mp4',
          originalSizeBytes: file.size
        };
      }

      if (chosenBlob) {
        blobs.push(chosenBlob);
        framePreviews.push(URL.createObjectURL(chosenBlob));
      }
    }

    if (blobs.length === 0) throw new Error('Could not capture frames from video.');
    return {
      primaryBlob: blobs[0],
      extraBlobs: blobs.slice(1),
      framePreviews,
      localVisual
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function getItemPrimaryCoords(item) {
  if (item.data.hasLocation && item.data.coordinates) {
    return { lat: item.data.coordinates.lat, lon: item.data.coordinates.lon, isAi: false, isGrounded: true, radiusKm: 0 };
  }
  const cands = item.data.vision?.candidates || [];
  const chosen = cands[item.activeCandidateIdx || 0] || cands[0];
  if (chosen && typeof chosen.lat === 'number' && typeof chosen.lon === 'number') {
    return {
      lat: chosen.lat,
      lon: chosen.lon,
      isAi: true,
      isGrounded: Boolean(chosen.grounding?.verified),
      radiusKm: chosen.radiusKm || 50
    };
  }
  return null;
}

function createPinIcon(pinNumber, selected = false, isAi = false, isGrounded = false) {
  let variant = '';
  if (isAi) variant = isGrounded ? ' grounded-pin' : ' ai-pin';
  const cls = `photo-marker${variant}${selected ? ' selected' : ''}`;
  return L.divIcon({
    className: '',
    html: `<div class="${cls}"><span>${pinNumber}</span></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28]
  });
}

function clearItemLayers(item) {
  ['marker', 'bearingLine', 'sunLine', 'shadowLine', 'aiCircle'].forEach((k) => {
    if (item[k]) {
      map.removeLayer(item[k]);
      item[k] = null;
    }
  });
}

function updateLegendVisibility() {
  const hasAny = state.items.some((i) => getItemPrimaryCoords(i))
    || state.solverLayer.getLayers().length > 0
    || state.clueLayer.getLayers().length > 0;
  mapLegend.classList.toggle('hidden', !hasAny);
  const hasOverlays = state.solverLayer.getLayers().length > 0 || state.clueLayer.getLayers().length > 0;
  clearOverlaysBtn.classList.toggle('hidden', !hasOverlays);
}

function refreshPinMarkers() {
  let pinIdx = 0;
  for (const item of state.items) {
    clearItemLayers(item);
    item.pinNumber = null;

    const coords = getItemPrimaryCoords(item);
    if (!coords) continue;

    pinIdx++;
    item.pinNumber = pinIdx;
    const isSelected = item.id === state.selectedId;
    const { lat, lon, isAi, isGrounded, radiusKm } = coords;

    const marker = L.marker([lat, lon], {
      icon: createPinIcon(pinIdx, isSelected, isAi, isGrounded),
      zIndexOffset: isSelected ? 500 : 100
    }).addTo(map);

    const addr = item.data.address;
    const activeCand = (item.data.vision?.candidates || [])[item.activeCandidateIdx || 0];
    let placeLabel;
    if (isAi && activeCand) {
      const prefix = activeCand.grounding?.verified
        ? '✓ Exact Pinpoint: '
        : (activeCand.isExact ? 'Street Estimate: ' : `General Area (${activeCand.precisionPct || 30}% precise): `);
      placeLabel = `${prefix}${activeCand.placeName || activeCand.generalArea || ''}`;
    } else {
      placeLabel = addr ? [addr.flag, addr.landmark || addr.city || addr.country].filter(Boolean).join(' ') : item.data.filename;
    }
    const previewImg = item.previewUrl || item.data.thumbnailDataUrl;

    marker.bindPopup(`
      <div class="popup-box">
        ${previewImg ? `<img src="${escapeHtml(previewImg)}" alt="${escapeHtml(item.data.filename)}" />` : ''}
        <div class="popup-title">${escapeHtml(item.data.filename)}</div>
        <div>${escapeHtml(placeLabel)}</div>
        <div class="popup-coords">${lat.toFixed(6)}, ${lon.toFixed(6)}</div>
      </div>
    `);

    marker.on('click', () => selectItem(item.id, false));
    item.marker = marker;

    if (activeCand && typeof activeCand.lat === 'number' && typeof activeCand.lon === 'number' && (isAi || isSelected)) {
      const verified = activeCand.grounding?.verified;
      const isGeneral = !activeCand.isExact && !verified;
      const color = verified ? '#34d399' : (isGeneral ? '#f59e0b' : '#a78bfa');
      item.aiCircle = L.circle([activeCand.lat, activeCand.lon], {
        radius: Math.max(25, (activeCand.radiusKm || radiusKm || 25) * 1000),
        color,
        fillColor: color,
        fillOpacity: isGeneral ? 0.11 : 0.15,
        weight: 2,
        dashArray: verified ? null : '6, 5'
      }).addTo(map);
    }

    if (!isAi && item.data.direction && Number.isFinite(item.data.direction.degrees)) {
      const dest = destinationPoint(lat, lon, item.data.direction.degrees, 350);
      item.bearingLine = L.polyline([[lat, lon], dest], {
        color: isSelected ? '#f59e0b' : '#38bdf8',
        weight: 3,
        opacity: 0.85,
        dashArray: '6, 5'
      }).addTo(map);
    }

    const solar = item.data.astronomy?.solar;
    if (solar && solar.isDaylight) {
      const sunEnd = destinationPoint(lat, lon, solar.azimuthDeg, 550);
      item.sunLine = L.polyline([[lat, lon], sunEnd], {
        color: '#facc15',
        weight: 2.5,
        opacity: 0.9
      }).addTo(map);

      const shadowEnd = destinationPoint(lat, lon, solar.shadowBearingDeg, 420);
      item.shadowLine = L.polyline([[lat, lon], shadowEnd], {
        color: '#94a3b8',
        weight: 2.5,
        opacity: 0.85,
        dashArray: '4, 6'
      }).addTo(map);
    }
  }
  updateLegendVisibility();
}

function zoomForRadiusKm(radiusKm, isVerified = false) {
  if (isVerified || radiusKm <= 0.08) return 18;
  if (radiusKm <= 0.5) return 16;
  if (radiusKm <= 5) return 13;
  if (radiusKm <= 35) return 11;
  if (radiusKm <= 140) return 8;
  if (radiusKm <= 450) return 6;
  return 4;
}

function fitAllPins() {
  const located = state.items.filter((i) => i.marker);
  if (located.length === 0) return;
  if (located.length === 1) {
    const item = located[0];
    const c = getItemPrimaryCoords(item);
    const activeCand = item.data.vision?.candidates?.[item.activeCandidateIdx || 0];
    const zoom = c.isAi ? zoomForRadiusKm(c.radiusKm, activeCand?.grounding?.verified) : 16;
    map.setView([c.lat, c.lon], zoom);
    item.marker.openPopup();
    return;
  }
  const group = L.featureGroup(located.map((i) => i.marker));
  map.fitBounds(group.getBounds().pad(0.25), { maxZoom: 16 });
}

function updateControls() {
  const total = state.items.length;
  const locatedCount = state.items.filter((i) => getItemPrimaryCoords(i) !== null).length;

  photoCount.textContent = String(total);
  locatedSummary.textContent = total > 0 ? `${locatedCount} located` : '';
  clearAllBtn.disabled = total === 0;
  exportJsonBtn.disabled = total === 0;
  exportCsvBtn.disabled = total === 0;
  fitAllBtn.disabled = locatedCount === 0;
}

function renderList() {
  photoList.innerHTML = '';
  if (state.items.length === 0) {
    photoList.innerHTML = `
      <li class="empty-state">
        Drop any photo, screenshot, or video clip above — or click <strong>Try 4 HD International Samples</strong> to test instant mapping.
      </li>`;
    return;
  }

  for (const item of state.items) {
    const d = item.data;
    const coords = getItemPrimaryCoords(item);
    const li = document.createElement('li');
    li.className = `photo-card${item.id === state.selectedId ? ' selected' : ''}`;

    const previewSrc = item.previewUrl || d.mediaUrl || d.thumbnailDataUrl;
    const addr = d.address;
    const topCand = d.vision?.candidates?.[0];
    let badgeHtml = `<span class="badge badge-warn">No GPS</span><span>${escapeHtml(d.camera?.model || formatBytes(d.sizeBytes))}</span>`;

    if (d.hasLocation) {
      const shortPlace = addr ? [addr.city || addr.landmark || addr.region, addr.country].filter(Boolean).join(', ') : '';
      badgeHtml = `<span class="badge badge-ok">${escapeHtml(addr?.flag || '📍')} 99% Exact</span><span>${escapeHtml(shortPlace || `${d.coordinates.lat.toFixed(3)}, ${d.coordinates.lon.toFixed(3)}`)}</span>`;
    } else if (coords?.isAi && topCand) {
      const verified = topCand.grounding?.verified;
      const precPct = topCand.precisionPct ?? 50;
      badgeHtml = `<span class="badge ${verified ? 'badge-grounded' : 'badge-ai'}">${escapeHtml(topCand.flag || '✨')} ${precPct}% Prec.</span><span>${escapeHtml(topCand.streetAddress || topCand.placeName || topCand.generalArea || '')}</span>`;
    }

    li.innerHTML = `
      <div class="thumb-wrap">
        ${previewSrc ? `<img src="${escapeHtml(previewSrc)}" alt="${escapeHtml(d.filename)}" />` : 'NO IMG'}
        ${item.pinNumber ? `<span class="pin-index">${item.pinNumber}</span>` : ''}
      </div>
      <div class="card-body">
        <div class="card-name" title="${escapeHtml(d.filename)}">${escapeHtml(d.filename)}</div>
        <div class="card-meta">${badgeHtml}</div>
      </div>
      <button class="remove-btn" title="Remove item" aria-label="Remove ${escapeHtml(d.filename)}">✕</button>
    `;

    li.addEventListener('click', (e) => {
      if (e.target.closest('.remove-btn')) {
        e.stopPropagation();
        removeItem(item.id);
        return;
      }
      selectItem(item.id, true);
    });

    photoList.appendChild(li);
  }
}

function makeKvRow(key, value) {
  if (value === null || value === undefined || value === '') return '';
  return `<span class="kv-key">${escapeHtml(key)}</span><span class="kv-val">${escapeHtml(value)}</span>`;
}

function renderEvidenceCard(title, rows) {
  const valid = rows.filter(([, v]) => v && (!Array.isArray(v) || v.length > 0));
  if (valid.length === 0) return '';
  return `
    <div class="evidence-card">
      <h4>${escapeHtml(title)}</h4>
      ${valid.map(([label, val]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(Array.isArray(val) ? val.join(', ') : val)}</p>`).join('')}
    </div>
  `;
}

function gaugeColor(pct) {
  if (pct >= 80) return 'linear-gradient(90deg, #10b981, #34d399)';
  if (pct >= 50) return 'linear-gradient(90deg, #0ea5e9, #38bdf8)';
  return 'linear-gradient(90deg, #f59e0b, #fbbf24)';
}

function refreshSimilarMarkers(item) {
  state.similarLayer.clearLayers();
  state.altCandidatesLayer.clearLayers();

  // Plot ALL alternative candidate pins (#2, #3, #4, #5) so when uncertain the user sees every possible spot on the map!
  const cands = item?.data?.vision?.candidates || [];
  const activeIdx = item?.activeCandidateIdx || 0;
  if (cands.length > 1) {
    cands.forEach((c, idx) => {
      if (idx === activeIdx || typeof c.lat !== 'number' || typeof c.lon !== 'number') return;
      const altIcon = L.divIcon({
        className: '',
        html: `<div class="alt-cand-marker">#${idx + 1}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      const marker = L.marker([c.lat, c.lon], { icon: altIcon, zIndexOffset: 150 })
        .bindPopup(`<div class="popup-box"><div class="popup-title">Option #${idx + 1}: ${escapeHtml(c.flag || '')} ${escapeHtml(c.placeName)}</div><div>Precision: ${c.precisionPct ?? 50}% (${escapeHtml(formatRadius(c.radiusKm))}) • Confidence: ${c.confidencePct ?? 50}%</div><div>${escapeHtml(c.reasoning || '')}</div></div>`)
        .addTo(state.altCandidatesLayer);
      marker.on('click', () => {
        item.activeCandidateIdx = idx;
        refreshPinMarkers();
        renderInspector();
      });
    });
  }

  const simList = item?.data?.vision?.webResearch?.similarLocations || [];
  if (simList.length === 0) return;

  const icon = L.divIcon({
    className: '',
    html: '<div class="similar-marker"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7]
  });

  simList.forEach((s) => {
    if (typeof s.lat !== 'number' || typeof s.lon !== 'number') return;
    L.marker([s.lat, s.lon], { icon, zIndexOffset: 50 })
      .bindPopup(`<div class="popup-box"><div class="popup-title">Similar Location: ${escapeHtml(s.name)}</div><div>${escapeHtml(s.formattedLabel)}</div><div class="popup-coords">${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}</div></div>`)
      .addTo(state.similarLayer);
  });
}

function renderInspector() {
  const item = state.items.find((i) => i.id === state.selectedId);
  if (manualActivePhotoBadge) {
    manualActivePhotoBadge.textContent = item ? `Adjusting: ${item.data.filename}` : 'General Mode';
  }
  if (!item) {
    state.similarLayer.clearLayers();
    state.altCandidatesLayer.clearLayers();
    inspector.classList.add('hidden');
    inspectorContent.innerHTML = '';
    renderGlobalChat();
    return;
  }
  refreshSimilarMarkers(item);
  renderGlobalChat();

  const d = item.data;
  const previewSrc = item.previewUrl || d.mediaUrl || d.thumbnailDataUrl;
  const addr = d.address;
  const cam = d.camera || {};
  const ts = d.timestamp || {};
  const astro = d.astronomy;
  const lv = d.localVisual;
  const vision = d.vision;
  const activeCand = vision?.candidates?.[item.activeCandidateIdx || 0];
  const matchedBrands = vision?.matchedBrands || [];

  const cameraLine = [cam.make, cam.model].filter(Boolean).join(' ');
  const exposureLine = [cam.focalLength, cam.aperture, cam.exposureTime, cam.iso ? `ISO ${cam.iso}` : null]
    .filter(Boolean)
    .join(' • ');

  let sourcePills = '';
  if (d.hasLocation) {
    sourcePills += `<span class="badge badge-ok">EXIF GPS</span>`;
  }
  if (activeCand) {
    if (activeCand.grounding?.verified) {
      sourcePills += `<span class="badge badge-grounded">✓ ${escapeHtml(activeCand.grounding.source)}</span>`;
    } else {
      sourcePills += `<span class="badge badge-ai">${escapeHtml(activeCand.precisionLabel || 'AI Estimate')} (${formatRadius(activeCand.radiusKm)})</span>`;
    }
  }
  if (matchedBrands.length > 0) {
    sourcePills += `<span class="badge badge-brand">🛍️ ${matchedBrands.length} Brand${matchedBrands.length === 1 ? '' : 's'}</span>`;
  }
  if (vision?.pipeline?.durationMs) {
    sourcePills += `<span class="badge badge-ai">${(vision.pipeline.durationMs / 1000).toFixed(1)}s • ${vision.pipeline.framesAnalyzed} Frame${vision.pipeline.framesAnalyzed === 1 ? '' : 's'}</span>`;
  }

  const sharpLabel = lv?.sharpnessScore
    ? (lv.autoSharpenedCrops ? `Clarity Enhanced (${lv.sharpnessScore}/100)` : `HD Crisp (${lv.sharpnessScore}/100)`)
    : 'Original HD';

  let html = `
    ${previewSrc ? `
      <div class="hd-photo-stage" id="hd-stage-trigger" title="Click to view full-resolution uncropped image">
        <div class="stage-top-badges">
          <span class="stage-chip">${escapeHtml(sharpLabel)}</span>
          <span class="stage-chip">🔍 Full-Res Zoom</span>
        </div>
        <img src="${escapeHtml(previewSrc)}" alt="${escapeHtml(d.filename)}" />
      </div>
    ` : ''}

    <div class="stage-footer">
      <div>
        <div class="inspector-title">${escapeHtml(d.filename)}</div>
        <div class="inspector-sub">${escapeHtml(formatBytes(d.sizeBytes))}${d.coordSource ? ` • ${escapeHtml(d.coordSource)}` : ''}</div>
      </div>
    </div>
    <div class="source-pill-row">${sourcePills}</div>

    ${item.framePreviews?.length ? `
      <div class="keyframe-strip" title="Anti-blur video keyframes analyzed together (click any frame to zoom)">
        ${item.framePreviews.map((u, idx) => `<img src="${escapeHtml(u)}" data-zoom-src="${escapeHtml(u)}" alt="Keyframe ${idx + 1}" />`).join('')}
      </div>
    ` : ''}
  `;

  // Dual Precision % & Area Confidence % Gauges
  if (d.hasLocation) {
    html += `
      <div class="metrics-duo">
        <div class="metric-gauge-card">
          <div class="metric-header">
            <span class="metric-title">Location Precision</span>
            <span class="metric-value" style="color:#34d399;">99%</span>
          </div>
          <div class="metric-bar-track"><div class="metric-bar-fill" style="width:99%;background:${gaugeColor(99)};"></div></div>
          <div class="metric-caption">Exact Embedded GPS Coordinates</div>
        </div>
        <div class="metric-gauge-card">
          <div class="metric-header">
            <span class="metric-title">Area Confidence</span>
            <span class="metric-value" style="color:#34d399;">100%</span>
          </div>
          <div class="metric-bar-track"><div class="metric-bar-fill" style="width:100%;background:${gaugeColor(100)};"></div></div>
          <div class="metric-caption">Hardware EXIF / XMP Telemetry</div>
        </div>
      </div>
    `;
  } else if (activeCand) {
    const precPct = activeCand.precisionPct ?? 50;
    const confPct = activeCand.confidencePct ?? Math.round((activeCand.confidence || 0.5) * 100);
    html += `
      <div class="metrics-duo">
        <div class="metric-gauge-card">
          <div class="metric-header">
            <span class="metric-title">Location Precision</span>
            <span class="metric-value" style="color:${precPct >= 80 ? '#34d399' : (precPct >= 50 ? '#38bdf8' : '#fbbf24')};">${precPct}%</span>
          </div>
          <div class="metric-bar-track"><div class="metric-bar-fill" style="width:${precPct}%;background:${gaugeColor(precPct)};"></div></div>
          <div class="metric-caption">${escapeHtml(activeCand.precisionLabel || 'Spatial Spread')} (${escapeHtml(formatRadius(activeCand.radiusKm))})</div>
        </div>
        <div class="metric-gauge-card">
          <div class="metric-header">
            <span class="metric-title">Area Confidence</span>
            <span class="metric-value" style="color:${confPct >= 80 ? '#34d399' : '#38bdf8'};">${confPct}%</span>
          </div>
          <div class="metric-bar-track"><div class="metric-bar-fill" style="width:${confPct}%;background:${gaugeColor(confPct)};"></div></div>
          <div class="metric-caption">Likelihood photo is inside this ${activeCand.isExact ? 'spot' : 'general area'}</div>
        </div>
      </div>
    `;

    // Honest General Area Banner whenever exact street/building is not known
    if (!activeCand.isExact && !activeCand.grounding?.verified) {
      html += `
        <div class="general-area-banner">
          <div><strong>General Area Estimate (${precPct}% Precise):</strong> ${escapeHtml(activeCand.flag || '')} ${escapeHtml(activeCand.generalArea || activeCand.placeName)} (${escapeHtml(formatRadius(activeCand.radiusKm))})</div>
          <div class="general-area-tip">
            Exact street address isn't visible in the frame, so showing the verified general region (${confPct}% area confidence).
            ${activeCand.whatWouldNarrowFurther ? `<em>To pinpoint further: ${escapeHtml(activeCand.whatWouldNarrowFurther)}</em>` : ''}
          </div>
        </div>
      `;
    }
  }

  html += `
    <div class="training-card">
      <h3>🎓 Train This Locator <span>${item.feedbackVerdict ? `Saved: ${escapeHtml(item.feedbackVerdict)}` : 'Is this area right?'}</span></h3>
      <div class="training-btn-row">
        <button type="button" class="btn-train yes${item.feedbackVerdict === 'correct' ? ' active' : ''}" data-verdict="correct">✓ Yes — Right</button>
        <button type="button" class="btn-train imprecise${item.feedbackVerdict === 'imprecise' ? ' active' : ''}" data-verdict="imprecise">~ Not Precise</button>
        <button type="button" class="btn-train no${item.feedbackVerdict === 'wrong' ? ' active' : ''}" data-verdict="wrong">✕ No — Wrong</button>
      </div>
      <div id="training-correction-form" class="training-correction-form${item.showCorrectionForm ? '' : ' hidden'}">
        <input id="train-actual-place" type="text" placeholder="Where was it actually? (e.g. Sainsbury's Loughton, Old Station Rd, IG10)" value="${escapeHtml(item.draftActualPlace || '')}" />
        <input id="train-user-note" type="text" placeholder="What visual clue proves it? (optional, e.g. brick facade / road sign)" value="${escapeHtml(item.draftUserNote || '')}" />
        <div class="training-form-actions">
          <button type="button" id="save-training-btn" class="btn btn-primary btn-sm" style="flex:1;">Save Lesson to Memory</button>
          <button type="button" id="ask-light-from-correction" class="btn btn-secondary btn-sm">Ask Light Gemini</button>
        </div>
      </div>
      ${item.feedbackMessage ? `<div class="training-saved-note">${escapeHtml(item.feedbackMessage)}</div>` : ''}
    </div>

    <div class="chat-card">
      <h3>💬 Light Gemini Research Chat <span>gemini-3.5-flash-lite</span></h3>
      <div class="chat-quick-chips">
        <button type="button" class="preset-chip chat-quick-btn" data-q="Give me 4 different possible branches or towns where this photo could have been taken and compare their clues.">Give other possible places</button>
        <button type="button" class="preset-chip chat-quick-btn" data-q="Inspect every store logo, brick detail, sign, and car park feature closely and search OpenStreetMap for matching locations.">Deeper logo &amp; brick research</button>
        <button type="button" class="preset-chip chat-quick-btn" data-q="${escapeHtml(matchedBrands[0] ? `Search for similar ${matchedBrands[0].name} branches in this region that match this building layout.` : 'Search nearby streets, stations, and similar landmarks in this region.')}">${escapeHtml(matchedBrands[0] ? `Search ${matchedBrands[0].name} branches` : 'Check nearby landmarks')}</button>
      </div>
      <div id="chat-messages" class="chat-messages">
        ${(item.chatHistory || []).length === 0
          ? '<div class="muted-text" style="font-size:11px;">Ask Light Gemini to investigate specific towns, store branches, signs, or alternative locations for this photo...</div>'
          : (item.chatHistory || []).map((m) => `
              <div class="chat-bubble ${m.role === 'user' ? 'user' : 'assistant'}">
                <div>${escapeHtml(m.text)}</div>
                ${m.suggestedLocations?.length ? `
                  <div class="chat-suggested-locs">
                    ${m.suggestedLocations.map((loc) => `
                      <button type="button" class="chat-loc-pill" data-chat-lat="${loc.lat}" data-chat-lon="${loc.lon}" data-chat-label="${escapeHtml(loc.placeName)}" data-chat-sub="${escapeHtml(loc.generalArea || loc.reasoning || '')}">
                        📍 ${escapeHtml(loc.flag || '')} <strong>${escapeHtml(loc.placeName)}</strong> — ${loc.precisionPct ?? 50}% prec (${escapeHtml(formatRadius(loc.radiusKm))})
                      </button>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
      </div>
      <form id="chat-research-form" class="chat-input-row">
        <input id="chat-research-input" type="text" placeholder="Talk to Light Gemini (e.g. 'Could this be Loughton Sainsbury's? Check Old Station Rd')" autocomplete="off" />
        <button type="submit" id="chat-research-send" class="btn btn-primary btn-sm">Ask</button>
      </form>
    </div>

    <button id="deep-visual-scan-btn" class="btn btn-ai btn-sm">
      ${getActiveVisionConfig()
        ? `✨ Re-Run Forensic Scan (${escapeHtml(getActiveVisionConfig().label)} • ${state.visionSettings.depth === 'fast' ? 'Turbo 1-Pass' : 'Smart Deep + OSM'})`
        : '✨ Enable AI Forensic Scan (UK & Global Store Logos, Bricks, Sun, OSM)'}
    </button>
  `;

  if (d.visionError) {
    html += `<div class="diagnostic-box">AI Visual Scan error: ${escapeHtml(d.visionError)}</div>`;
  }

  // Detected Store Logos, Supermarkets & Chains Card
  if (matchedBrands.length > 0) {
    html += `
      <div class="detail-card">
        <h3>🛍️🏪 Detected Store Logos &amp; Retail Chains <span>${matchedBrands.length} matched</span></h3>
        <div class="brands-list">
          ${matchedBrands.map((b) => `
            <div class="brand-hit-card">
              <div class="brand-hit-top">
                <span>${escapeHtml(b.name)}</span>
                <span class="badge badge-brand">${escapeHtml(b.category)}</span>
              </div>
              <div class="brand-hit-footprint">📍 Footprint: ${escapeHtml(b.footprint)}</div>
              <div class="brand-hit-cue">${escapeHtml(b.visualSignature)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  const displayCoords = d.coordinates || activeCand?.coordinates || null;
  if (displayCoords) {
    const decStr = `${displayCoords.lat.toFixed(6)}, ${displayCoords.lon.toFixed(6)}`;
    const isGeneralOnly = !d.hasLocation && activeCand && !activeCand.isExact && !activeCand.grounding?.verified;
    html += `
      <div class="detail-card">
        <h3>${isGeneralOnly ? 'General Area Center & Region' : `Location Details (${escapeHtml(activeCand?.grounding?.verified ? activeCand.grounding.source : (addr?.provider || 'EXIF GPS'))})`}</h3>
        <div class="formatted-address">${escapeHtml(addr?.flag ? `${addr.flag} ` : '')}${escapeHtml(isGeneralOnly ? (activeCand.generalArea || addr?.displayName || decStr) : (addr?.displayName || decStr))}</div>
        ${addr?.nativeName ? `<div class="native-name">Local name: ${escapeHtml(addr.nativeName)}</div>` : ''}
        ${activeCand?.grounding?.verified ? `
          <div class="grounding-callout">
            <strong>✓ Ground-Truth Pinpointed:</strong> ${escapeHtml(activeCand.grounding.matchedAddress)}
            ${activeCand.grounding.snappedDistanceKm > 0 ? ` (snapped ${activeCand.grounding.snappedDistanceKm < 1 ? `${Math.round(activeCand.grounding.snappedDistanceKm * 1000)} m` : `${activeCand.grounding.snappedDistanceKm} km`} to exact building)` : ''}
          </div>
        ` : ''}
        <div class="kv-grid">
          ${!isGeneralOnly ? makeKvRow('Landmark', addr?.landmark) : ''}
          ${!isGeneralOnly ? makeKvRow('Street', addr?.street || activeCand?.streetAddress) : ''}
          ${makeKvRow('Area', activeCand?.generalArea || addr?.neighborhood)}
          ${makeKvRow('City / Town', addr?.city || activeCand?.city)}
          ${makeKvRow('Region', addr?.region || activeCand?.region)}
          ${!isGeneralOnly ? makeKvRow('Postcode', addr?.postcode) : ''}
          ${makeKvRow('Country', addr?.country ? `${addr.country}${addr.countryCode ? ` (${addr.countryCode})` : ''}` : activeCand?.country)}
        </div>
        <div class="coord-row" style="margin-top:8px;">
          <span>${escapeHtml(decStr)}</span>
          <button class="copy-btn" data-copy="${escapeHtml(decStr)}">Copy</button>
        </div>
        <div class="coord-row">
          <span>${escapeHtml(displayCoords.dms)}</span>
          <button class="copy-btn" data-copy="${escapeHtml(displayCoords.dms)}">Copy</button>
        </div>
        <div class="link-row">
          <a class="map-link map-link-sv" href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=${displayCoords.lat.toFixed(6)},${displayCoords.lon.toFixed(6)}" target="_blank" rel="noopener noreferrer">👁 Street View ↗</a>
          <a class="map-link" href="${escapeHtml(displayCoords.googleMapsUrl)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
          <a class="map-link" href="${escapeHtml(displayCoords.openStreetMapUrl)}" target="_blank" rel="noopener noreferrer">OpenStreetMap ↗</a>
          <a class="map-link" href="${escapeHtml(displayCoords.appleMapsUrl)}" target="_blank" rel="noopener noreferrer">Apple Maps ↗</a>
        </div>
      </div>
    `;
  } else {
    html += `<div class="diagnostic-box">${escapeHtml(d.diagnostic)}</div>`;
  }

  if (vision) {
    html += `
      <div class="detail-card">
        <h3>${vision.candidates?.length > 1 ? `Possible Locations (${vision.candidates.length} Options)` : 'Forensic Intelligence Breakdown'} <span>${escapeHtml(vision.model || vision.providerLabel || vision.provider)}</span></h3>
        ${vision.summary ? `<p class="ai-summary">${escapeHtml(vision.summary)}</p>` : ''}
        ${vision.candidates?.length ? `
          <div class="candidate-list">
            ${vision.candidates.map((c, idx) => `
              <div class="candidate-card${(item.activeCandidateIdx || 0) === idx ? ' active' : ''}" data-cand-idx="${idx}">
                <div class="candidate-top">
                  <span>#${idx + 1} ${escapeHtml(c.flag || '')} ${escapeHtml(c.placeName)}</span>
                  <span class="badge ${c.grounding?.verified ? 'badge-grounded' : 'badge-ai'}">
                    ${c.grounding?.verified ? '✓ Exact' : escapeHtml(c.precisionLabel || 'Area')}
                  </span>
                </div>
                <div class="candidate-sub">${escapeHtml([c.streetAddress, c.generalArea || [c.city, c.region, c.country].filter(Boolean).join(', ')].filter(Boolean).join(' • '))}</div>
                <div class="candidate-metrics-row">
                  <span>Precision: ${c.precisionPct ?? 50}% (${formatRadius(c.radiusKm)})</span>
                  <span>•</span>
                  <span>Area Confidence: ${c.confidencePct ?? Math.round((c.confidence || 0) * 100)}%</span>
                  ${c.collectiveTrained ? '<span class="badge badge-ok">🧠 Community Verified</span>' : ''}
                  ${c.streetViewUrl ? `<a class="cand-sv-link" href="${escapeHtml(c.streetViewUrl)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">👁 Street View ↗</a>` : ''}
                </div>
                ${c.collectiveWarning ? `<div class="match-contra">⚠ ${escapeHtml(c.collectiveWarning)}</div>` : ''}
                ${c.reasoning ? `<div class="candidate-reason">${escapeHtml(c.reasoning)}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div class="evidence-grid">
          ${vision.deductionChain ? renderEvidenceCard('🧠 Forensic Deduction & Ruled-Out Regions', [
            ['Region', vision.deductionChain.regionNarrowing],
            ['Country', vision.deductionChain.countryNarrowing],
            ['Pinpointing', vision.deductionChain.localPinpointing],
            ['Ruled Out', vision.deductionChain.ruledOut]
          ]) : ''}
          ${vision.languageAndText ? renderEvidenceCard('🔤 Exact OCR, Logos & Brands', [
            ['Text Seen', vision.languageAndText.detectedText],
            ['Brands/Domains', vision.languageAndText.brandsOrDomains],
            ['Scripts', vision.languageAndText.scripts],
            ['Languages', vision.languageAndText.languages]
          ]) : ''}
          ${vision.architecture ? renderEvidenceCard('🧱 Bricks & Exterior Architecture', [
            ['Materials', vision.architecture.buildingMaterials],
            ['Brick/Masonry', vision.architecture.brickAndMasonry],
            ['Roof Style', vision.architecture.roofStyle],
            ['Windows/Facade', vision.architecture.windowAndFacadeClues],
            ['Regional Style', vision.architecture.regionalStyle]
          ]) : ''}
          ${vision.indoorForensics ? renderEvidenceCard('🔌🏠 Indoor & Hardware Forensics', [
            ['Outlets/Switches', vision.indoorForensics.electricalOutletsAndSwitches],
            ['Windows/Handles', vision.indoorForensics.windowsAndHandles],
            ['Heating/Cooling', vision.indoorForensics.heatingAndCooling],
            ['Doors/Trim', vision.indoorForensics.doorsLocksAndTrim],
            ['Household Items', vision.indoorForensics.householdBrandsAndItems]
          ]) : ''}
          ${vision.infrastructure ? renderEvidenceCard('🛣️ Roads & Street Infrastructure', [
            ['Driving Side', vision.infrastructure.drivingSide],
            ['Road Markings', vision.infrastructure.roadMarkings],
            ['License Plates', vision.infrastructure.licensePlates],
            ['Poles/Bollards', vision.infrastructure.polesAndBollards],
            ['Street Furniture', vision.infrastructure.streetFurniture]
          ]) : ''}
          ${vision.sunAndAstronomy ? renderEvidenceCard('☀️🌙 Sun & Moon Clues', [
            ['Sun Direction', vision.sunAndAstronomy.sunDirection],
            ['Shadows', vision.sunAndAstronomy.shadowAnalysis],
            ['Moon', vision.sunAndAstronomy.moonObservation],
            ['Time/Light', vision.sunAndAstronomy.lightingTimeOfDay],
            ['Hemisphere', vision.sunAndAstronomy.hemisphereHint]
          ]) : ''}
          ${vision.natureAndTerrain ? renderEvidenceCard('🌿 Nature, Terrain & Soil', [
            ['Vegetation', vision.natureAndTerrain.vegetation],
            ['Soil/Geology', vision.natureAndTerrain.soilAndGeology],
            ['Topography', vision.natureAndTerrain.topography],
            ['Climate', vision.natureAndTerrain.climateZone]
          ]) : ''}
          ${vision.landmarks ? renderEvidenceCard('🗼 Landmarks & Culture', [
            ['Landmarks', vision.landmarks.recognizableLandmarks],
            ['Cultural Cues', vision.landmarks.culturalCues]
          ]) : ''}
        </div>
      </div>
    `;
  }

  // Live Web Research, Similar Locations & Street Reference Photos
  const wr = vision?.webResearch;
  if (wr && (wr.similarLocations?.length || wr.wikipediaSnippets?.length || wr.referencePhotos?.length || wr.nearbyContexts?.length)) {
    html += `
      <div class="detail-card">
        <h3>🌐 Web Research &amp; Similar Locations <span>${wr.similarLocations?.length || 0} similar</span></h3>
        ${wr.similarLocations?.length ? `
          <div class="similar-list">
            ${wr.similarLocations.map((s) => `
              <div class="similar-item" data-sim-lat="${s.lat}" data-sim-lon="${s.lon}" data-sim-name="${escapeHtml(s.formattedLabel)}">
                <div class="similar-top">
                  <span>📍 ${escapeHtml(s.name)}</span>
                  <span class="muted-text">${s.distKm !== null && s.distKm !== undefined ? `${s.distKm} km` : ''}</span>
                </div>
                <div class="similar-sub">${escapeHtml(s.formattedLabel)}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}
        ${wr.referencePhotos?.length ? wr.referencePhotos.map((rp) => `
          <div class="ref-photo-row">
            <img src="${escapeHtml(rp.thumbUrl)}" data-zoom-src="${escapeHtml(rp.thumbUrl)}" alt="${escapeHtml(rp.title)}" />
            <div>
              <div style="font-size:11px;font-weight:700;">Wikimedia Street Check (${rp.distMeters}m away)</div>
              <div class="similar-sub">${escapeHtml(rp.title)}</div>
              <a class="map-link" style="margin-top:4px;" href="${escapeHtml(rp.pageUrl)}" target="_blank" rel="noopener noreferrer">View Source ↗</a>
            </div>
          </div>
        `).join('') : ''}
        ${wr.nearbyContexts?.length ? `
          <div class="evidence-card" style="margin-top:7px;">
            <h4>OSM Surrounding Fact-Check</h4>
            ${wr.nearbyContexts.map((ctx) => `
              <p><strong>${escapeHtml(ctx.placeName)}:</strong> ${escapeHtml([
                ctx.nearbyStreets?.length ? `Streets: ${ctx.nearbyStreets.slice(0, 4).join(', ')}` : null,
                ctx.nearbyStations?.length ? `Stations: ${ctx.nearbyStations.slice(0, 2).join(', ')}` : null,
                ctx.nearbyShops?.length ? `Neighbors: ${ctx.nearbyShops.slice(0, 4).join(', ')}` : null
              ].filter(Boolean).join(' • ') || 'Sparse surrounding OSM tags')}</p>
            `).join('')}
          </div>
        ` : ''}
        ${wr.wikipediaSnippets?.length ? wr.wikipediaSnippets.slice(0, 3).map((w) => `
          <div class="wiki-snippet-item">
            <a href="${escapeHtml(w.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w.title)} ↗</a>
            <div>${escapeHtml(w.snippet)}</div>
          </div>
        `).join('') : ''}
      </div>
    `;
  }

  if (astro && (astro.solar || astro.lunar)) {
    const s = astro.solar;
    const l = astro.lunar;
    html += `
      <div class="detail-card">
        <h3>☀️🌙 Sun &amp; Moon Astronomy <span>${astro.dateAssumed ? 'current time' : 'EXIF time'}</span></h3>
        <div class="kv-grid">
          ${s ? makeKvRow('Daylight', s.daylightPhase) : ''}
          ${s ? makeKvRow('Sun Position', `${s.altitudeDeg}° elev • ${s.azimuthDeg}° ${s.azimuthCardinal}`) : ''}
          ${s ? makeKvRow('Shadow Points', `${s.shadowBearingDeg}° ${s.shadowCardinal}${s.shadowToHeightRatio ? ` (ratio ${s.shadowToHeightRatio}:1)` : ''}`) : ''}
          ${s ? makeKvRow('Hemisphere', s.hemisphereNote) : ''}
          ${l ? makeKvRow('Moon Phase', `${l.phaseName} (${l.illuminationPct}% lit)`) : ''}
          ${l ? makeKvRow('Moon Tilt', l.hemisphereOrientation) : ''}
        </div>
      </div>
    `;
  }

  if (lv) {
    const pal = lv.palette || {};
    html += `
      <div class="detail-card">
        <h3>Local Pixel &amp; Clarity Signals <span>instant</span></h3>
        <div class="kv-grid">
          ${makeKvRow('Sharpness', `${lv.sharpnessScore ?? '—'}/100${lv.autoSharpenedCrops ? ' (1:1 Crops Clarity-Boosted)' : ' (Crisp Native)'}`)}
          ${makeKvRow('Lighting', lv.lighting)}
          ${makeKvRow('Bright Hotspot', lv.lightHotspot)}
          ${makeKvRow('Light → Shadow', lv.shadowFall)}
        </div>
        <div class="palette-bars">
          <div class="bar-row"><span>Sky / Blue</span><div class="bar-track"><div class="bar-fill" style="width:${pal.skyPct || 0}%;background:#38bdf8;"></div></div><span>${pal.skyPct || 0}%</span></div>
          <div class="bar-row"><span>Vegetation</span><div class="bar-track"><div class="bar-fill" style="width:${pal.vegetationPct || 0}%;background:#34d399;"></div></div><span>${pal.vegetationPct || 0}%</span></div>
          <div class="bar-row"><span>Brick / Warm</span><div class="bar-track"><div class="bar-fill" style="width:${pal.brickWarmPct || 0}%;background:#f97316;"></div></div><span>${pal.brickWarmPct || 0}%</span></div>
          <div class="bar-row"><span>Stone / Road</span><div class="bar-track"><div class="bar-fill" style="width:${pal.stoneConcretePct || 0}%;background:#94a3b8;"></div></div><span>${pal.stoneConcretePct || 0}%</span></div>
          <div class="bar-row"><span>Water</span><div class="bar-track"><div class="bar-fill" style="width:${pal.waterPct || 0}%;background:#0284c7;"></div></div><span>${pal.waterPct || 0}%</span></div>
        </div>
      </div>
    `;
  }

  if (cameraLine || exposureLine || ts.takenAt || d.altitude || d.direction) {
    html += `
      <div class="detail-card">
        <h3>Camera &amp; GPS Telemetry</h3>
        <div class="kv-grid">
          ${makeKvRow('Camera', cameraLine)}
          ${makeKvRow('Lens', cam.lens)}
          ${makeKvRow('Settings', exposureLine)}
          ${d.altitude ? makeKvRow('Altitude', `${d.altitude.meters} m (${d.altitude.feet} ft)${d.altitude.belowSeaLevel ? ' below sea level' : ''}`) : ''}
          ${d.direction ? makeKvRow('Heading', `${d.direction.degrees}° ${d.direction.cardinal} (${d.direction.ref})`) : ''}
          ${makeKvRow('Taken At', ts.takenAt ? `${ts.takenAt}${ts.offset ? ` (${ts.offset})` : ''}` : null)}
          ${makeKvRow('Dimensions', cam.width && cam.height ? `${cam.width} × ${cam.height}` : null)}
        </div>
      </div>
    `;
  }

  inspectorContent.innerHTML = html;
  inspector.classList.remove('hidden');

  const stageTrigger = document.getElementById('hd-stage-trigger');
  if (stageTrigger && previewSrc) {
    stageTrigger.addEventListener('click', () => openLightbox(previewSrc, `${d.filename} (${sharpLabel})`));
  }

  for (const kf of inspectorContent.querySelectorAll('[data-zoom-src]')) {
    kf.addEventListener('click', () => openLightbox(kf.getAttribute('data-zoom-src'), `${d.filename} — Video Keyframe`));
  }

  const deepBtn = document.getElementById('deep-visual-scan-btn');
  if (deepBtn) {
    deepBtn.addEventListener('click', () => runDeepVisualScan(item));
  }

  // Training feedback button bindings
  for (const tBtn of inspectorContent.querySelectorAll('.btn-train')) {
    tBtn.addEventListener('click', async () => {
      const verdict = tBtn.getAttribute('data-verdict');
      item.feedbackVerdict = verdict;
      if (verdict === 'correct') {
        item.showCorrectionForm = false;
        await submitTrainingFeedback(item, 'correct', '', '');
      } else {
        item.showCorrectionForm = true;
        renderInspector();
        document.getElementById('train-actual-place')?.focus();
      }
    });
  }

  const saveTrainBtn = document.getElementById('save-training-btn');
  if (saveTrainBtn) {
    saveTrainBtn.addEventListener('click', async () => {
      const actualPlace = document.getElementById('train-actual-place')?.value.trim() || '';
      const userNote = document.getElementById('train-user-note')?.value.trim() || '';
      item.draftActualPlace = actualPlace;
      item.draftUserNote = userNote;
      await submitTrainingFeedback(item, item.feedbackVerdict || 'wrong', actualPlace, userNote);
    });
  }

  const askFromCorrBtn = document.getElementById('ask-light-from-correction');
  if (askFromCorrBtn) {
    askFromCorrBtn.addEventListener('click', () => {
      const actualPlace = document.getElementById('train-actual-place')?.value.trim() || '';
      const userNote = document.getElementById('train-user-note')?.value.trim() || '';
      const q = actualPlace
        ? `Check if this photo matches "${actualPlace}"${userNote ? ` (clue: ${userNote})` : ''}. Search OpenStreetMap and compare it against other similar branches.`
        : 'Look closer at the photo and suggest 4 different possible locations with exact reasoning.';
      sendLightGeminiChat(item, q);
    });
  }

  // Light Gemini Research Chat bindings
  const chatForm = document.getElementById('chat-research-form');
  if (chatForm) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const inputEl = document.getElementById('chat-research-input');
      const msg = inputEl?.value.trim() || '';
      if (!msg) return;
      inputEl.value = '';
      sendLightGeminiChat(item, msg);
    });
  }

  for (const qChip of inspectorContent.querySelectorAll('.chat-quick-btn')) {
    qChip.addEventListener('click', () => {
      const q = qChip.getAttribute('data-q') || '';
      if (q) sendLightGeminiChat(item, q);
    });
  }

  for (const locBtn of inspectorContent.querySelectorAll('.chat-loc-pill')) {
    locBtn.addEventListener('click', () => {
      const lat = Number(locBtn.getAttribute('data-chat-lat'));
      const lon = Number(locBtn.getAttribute('data-chat-lon'));
      const label = locBtn.getAttribute('data-chat-label') || 'Light Gemini Research Match';
      const sub = locBtn.getAttribute('data-chat-sub') || '';
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        plotSearchPin(lat, lon, `💬 ${label}`, sub);
      }
    });
  }

  for (const card of inspectorContent.querySelectorAll('.candidate-card')) {
    card.addEventListener('click', () => {
      const idx = Number(card.getAttribute('data-cand-idx'));
      item.activeCandidateIdx = idx;
      const cand = item.data.vision.candidates[idx];
      refreshPinMarkers();
      renderInspector();
      if (cand && typeof cand.lat === 'number' && typeof cand.lon === 'number') {
        map.setView([cand.lat, cand.lon], zoomForRadiusKm(cand.radiusKm, cand.grounding?.verified), { animate: true });
      }
    });
  }

  for (const sim of inspectorContent.querySelectorAll('.similar-item')) {
    sim.addEventListener('click', () => {
      const lat = Number(sim.getAttribute('data-sim-lat'));
      const lon = Number(sim.getAttribute('data-sim-lon'));
      const label = sim.getAttribute('data-sim-name') || 'Similar Location';
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        plotSearchPin(lat, lon, '🌐 Similar Location Match', label);
      }
    });
  }

  for (const btn of inspectorContent.querySelectorAll('.copy-btn')) {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
      } catch {
        btn.textContent = 'Failed';
      }
    });
  }
}

async function fetchTrainingStats() {
  try {
    const res = await fetch('/api/training', { headers: buildAccessHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    state.trainingStats = data;
    const sharedTotal = (data.aiGlobalTotal || 0) + (data.passiveSpotsLearned || 0);
    if (trainingCountEl) trainingCountEl.textContent = String(sharedTotal);
  } catch {
    // ignore
  }
}

function renderTrainingModal() {
  const s = state.trainingStats || { total: 0, aiGlobalTotal: 0, passiveSpotsLearned: 0, correct: 0, imprecise: 0, wrong: 0, entries: [] };
  trainingStatsBar.innerHTML = `
    <div class="t-stat"><strong style="color:#ff0033;">${s.aiGlobalTotal || 0}</strong><span>Shared Lessons</span></div>
    <div class="t-stat"><strong style="color:#3ea6ff;">${s.passiveSpotsLearned || 0}</strong><span>Street Spots</span></div>
    <div class="t-stat"><strong style="color:#2ba640;">${s.total || 0}</strong><span>Your Entries</span></div>
    <div class="t-stat"><strong style="color:#f9ab00;">${s.wrong || 0}</strong><span>Corrections</span></div>
  `;
  if (!s.entries || s.entries.length === 0) {
    trainingEntriesList.innerHTML = '<li class="empty-state">No training feedback saved yet. Scan a photo and click Yes, Not Precise, or No to teach the locator!</li>';
    return;
  }
  trainingEntriesList.innerHTML = '';
  for (const e of s.entries) {
    const li = document.createElement('li');
    li.className = 'training-entry-row';
    const badgeClass = e.verdict === 'correct' ? 'badge-ok' : (e.verdict === 'imprecise' ? 'badge-warn' : 'badge-ai');
    li.innerHTML = `
      <div>
        <div><span class="badge ${badgeClass}">${escapeHtml(e.verdict.toUpperCase())}</span> <strong>${escapeHtml(e.actualPlace || e.predictedPlace || e.filename)}</strong></div>
        ${e.predictedPlace && e.actualPlace ? `<div class="muted-text">Was guessed: ${escapeHtml(e.predictedPlace)}</div>` : ''}
        ${e.userNote ? `<div style="color:#cbd5e1;margin-top:2px;">Clue: ${escapeHtml(e.userNote)}</div>` : ''}
        ${e.brands?.length ? `<div class="muted-text">Brands: ${escapeHtml(e.brands.join(', '))}</div>` : ''}
      </div>
      <button type="button" class="remove-btn" title="Delete lesson">✕</button>
    `;
    li.querySelector('.remove-btn').addEventListener('click', async () => {
      await fetch(`/api/training/${encodeURIComponent(e.id)}`, { method: 'DELETE', headers: buildAccessHeaders() });
      await fetchTrainingStats();
      renderTrainingModal();
    });
    trainingEntriesList.appendChild(li);
  }
}

async function submitTrainingFeedback(item, verdict, actualPlace, userNote) {
  const d = item.data;
  const activeCand = d.vision?.candidates?.[item.activeCandidateIdx || 0];
  const coords = d.coordinates || activeCand?.coordinates || null;

  showStatus('Saving your training feedback to locator memory...', 'loading');
  try {
    const res = await fetch('/api/training/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...buildAccessHeaders() },
      body: JSON.stringify({
        verdict,
        storageId: item.storageId || d.storageId || null,
        filename: d.filename,
        predictedPlace: activeCand?.placeName || d.address?.displayName || null,
        predictedCountry: activeCand?.country || d.address?.country || null,
        predictedCountryCode: activeCand?.countryCode || d.address?.countryCode || null,
        predictedLat: coords?.lat ?? null,
        predictedLon: coords?.lon ?? null,
        actualPlace,
        userNote,
        brands: (d.vision?.matchedBrands || []).map((b) => b.name),
        detectedText: d.vision?.languageAndText?.detectedText || [],
        architectureSummary: d.vision?.architecture?.regionalStyle || d.vision?.architecture?.brickAndMasonry || null,
        summary: d.vision?.summary || null
      })
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

    state.trainingStats = payload.stats;
    fetchTrainingStats();

    item.showCorrectionForm = false;
    const savedLoc = payload.entry?.actualPlace
      ? `Learned "${payload.entry.actualPlace}"${payload.entry.actualLat ? ` (${payload.entry.actualLat}, ${payload.entry.actualLon})` : ''} — now active for ALL users!`
      : (verdict === 'correct' ? 'Confirmed accurate — shared with all users!' : 'Feedback saved — trains the locator for all users!');
    item.feedbackMessage = `✓ ${savedLoc}`;
    renderInspector();
    fetchStorageSummary();
    showStatus(`Trained for ALL users (${payload.stats.aiGlobalTotal || payload.stats.total} shared lessons + passive street learning triggered)!`, 'success');

    // If user gave a corrected place and it geocoded cleanly, jump the map to their true spot!
    if (payload.entry?.actualLat && payload.entry?.actualLon) {
      plotSearchPin(payload.entry.actualLat, payload.entry.actualLon, `🎓 Trained Location: ${payload.entry.actualPlace}`, userNote || 'Saved to training memory');
    }
  } catch (err) {
    showStatus(`Could not save training feedback: ${err.message}`, 'error');
  }
}

async function sendLightGeminiChat(item, userMessage) {
  if (!getActiveVisionConfig()) {
    openVisionModal();
    return;
  }
  item.chatHistory = item.chatHistory || [];
  item.chatHistory.push({ role: 'user', text: userMessage });
  renderInspector();

  const sendBtn = document.getElementById('chat-research-send');
  if (sendBtn) {
    sendBtn.disabled = true;
    sendBtn.textContent = '...';
  }
  showStatus('Light Gemini (3.5 Flash Lite) is researching your question & searching OpenStreetMap...', 'loading');

  try {
    const form = new FormData();
    const uploadBlob = item.resizedBlob || item.file;
    if (uploadBlob) {
      form.append('photo', uploadBlob, item.data.filename);
    }
    if (item.storageId || item.data.storageId) {
      form.append('storageId', item.storageId || item.data.storageId);
    }
    form.append('message', userMessage);
    form.append('history', JSON.stringify(item.chatHistory.slice(-6).map((m) => ({ role: m.role, text: m.text }))));
    form.append('photoAnalysis', JSON.stringify(item.data.vision || {}));

    const res = await fetch('/api/chat-research', {
      method: 'POST',
      headers: buildVisionHeaders(),
      body: form
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

    item.chatHistory.push({
      role: 'assistant',
      text: payload.reply,
      suggestedLocations: payload.suggestedLocations || [],
      webHits: payload.webHits || []
    });
    renderInspector();

    const chatBox = document.getElementById('chat-messages');
    if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
    fetchStorageSummary();

    showStatus(`Light Gemini researched ${payload.webHits?.length || 0} web/OSM matches in ${(payload.durationMs / 1000).toFixed(1)}s.`, 'success');
  } catch (err) {
    item.chatHistory.push({ role: 'assistant', text: `Research error: ${err.message}` });
    renderInspector();
    showStatus(`Light Gemini chat error: ${err.message}`, 'error');
  }
}

async function runDeepVisualScan(item) {
  if (!getActiveVisionConfig()) {
    openVisionModal();
    return;
  }
  const btn = document.getElementById('deep-visual-scan-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Scanning store logos, architecture & OpenStreetMap...';
  }
  const t0 = performance.now();
  showStatus(`Scanning ${item.data.filename} at full HD clarity + 1:1 logo/sign crops...`, 'loading');

  try {
    const form = new FormData();
    // Prefer original lossless file over re-encoded blob unless oversized or video; fall back to server storageId for restored items!
    const uploadBlob = item.resizedBlob || item.file;
    const savedId = item.storageId || item.data.storageId || null;
    if (!uploadBlob && !savedId) throw new Error('Source image data is no longer available.');
    if (uploadBlob) {
      form.append('photo', uploadBlob, item.data.filename);
    }
    if (savedId) {
      form.append('storageId', savedId);
    }

    for (const extra of (item.extraBlobs || [])) {
      form.append('extraFrames', extra, 'detail-crop.jpg');
    }

    const nonGpsContext = {
      mediaType: item.data.localVisual?.mediaType || 'photo',
      timestamp: item.data.timestamp?.takenAt || null,
      camera: [item.data.camera?.make, item.data.camera?.model].filter(Boolean).join(' ') || null,
      direction: item.data.direction ? `${item.data.direction.degrees}° ${item.data.direction.cardinal}` : null,
      hints: item.data.metadataHints || null,
      localVisual: item.data.localVisual || null
    };
    form.append('context', JSON.stringify(nonGpsContext));
    form.append('analysisDepth', state.visionSettings.depth || 'deep');

    const res = await fetch('/api/visual-analyze', {
      method: 'POST',
      headers: buildVisionHeaders(),
      body: form
    });
    const payload = await res.json();
    if (res.status === 401 && payload.requiresAccessCode) {
      openVisionModal();
    }
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

    item.data.vision = payload.vision;
    item.data.visionError = null;
    item.activeCandidateIdx = 0;

    if (!item.data.hasLocation && payload.address) {
      item.data.address = payload.address;
      item.data.locationSource = 'ai_vision';
    } else if (item.data.hasLocation && payload.vision?.candidates?.[0]) {
      item.data.locationSource = 'both';
    }

    refreshPinMarkers();
    renderList();
    renderInspector();
    updateControls();
    fetchStorageSummary();

    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
    const top = payload.vision?.candidates?.[0];
    if (top && typeof top.lat === 'number' && typeof top.lon === 'number') {
      map.setView([top.lat, top.lon], zoomForRadiusKm(top.radiusKm, top.grounding?.verified), { animate: true });
      showStatus(
        `${top.flag || ''} ${top.placeName} — ${top.precisionPct}% precise (${top.precisionLabel}) • ${top.confidencePct}% area confidence (${elapsedSec}s)`,
        'success'
      );
    } else {
      showStatus(`Visual clues extracted in ${elapsedSec}s, though no specific coordinates met confidence threshold.`);
    }
  } catch (err) {
    item.data.visionError = err.message;
    renderInspector();
    showStatus(`Forensic Visual Scan failed: ${err.message}`, 'error');
  }
}

function selectItem(id, panToMap = true) {
  state.selectedId = id;
  revealWorkspaceMap();
  refreshPinMarkers();
  renderList();
  renderInspector();

  if (panToMap) {
    const item = state.items.find((i) => i.id === id);
    const coords = item ? getItemPrimaryCoords(item) : null;
    if (coords) {
      const activeCand = item.data.vision?.candidates?.[item.activeCandidateIdx || 0];
      const targetZoom = coords.isAi
        ? zoomForRadiusKm(coords.radiusKm, activeCand?.grounding?.verified)
        : 16;
      setTimeout(() => {
        map.invalidateSize();
        map.setView([coords.lat, coords.lon], targetZoom, { animate: true });
        item.marker?.openPopup();
      }, 90);
    }
  }
}

function cleanupItemPreviews(item) {
  if (item.previewUrl && item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
  if (Array.isArray(item.framePreviews)) {
    item.framePreviews.forEach((u) => {
      if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
  }
}

function removeItem(id) {
  const idx = state.items.findIndex((i) => i.id === id);
  if (idx === -1) return;
  const [removed] = state.items.splice(idx, 1);
  clearItemLayers(removed);
  cleanupItemPreviews(removed);

  if (state.selectedId === id) {
    state.selectedId = state.items[0]?.id ?? null;
  }

  refreshPinMarkers();
  renderList();
  renderInspector();
  updateControls();
}

function clearAll() {
  for (const item of state.items) {
    clearItemLayers(item);
    cleanupItemPreviews(item);
  }
  state.items = [];
  state.selectedId = null;
  hideStatus();
  renderList();
  renderInspector();
  updateControls();
  updateLegendVisibility();
}

async function uploadFiles(files) {
  const fileList = Array.from(files || []);
  if (fileList.length === 0) return;

  const t0 = performance.now();
  showStatus(`Preparing ${fileList.length} HD item${fileList.length === 1 ? '' : 's'} (extracting 1:1 anti-blur logo/sign crops)...`, 'loading');

  // Prepare all files in parallel for speed!
  let prepped;
  try {
    prepped = await Promise.all(fileList.map(async (file) => {
      const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);
      if (isVideo) {
        const vf = await extractVideoKeyframes(file);
        return {
          isVideo: true,
          file,
          uploadPrimary: vf.primaryBlob,
          uploadName: `${file.name}-frame1.jpg`,
          previewUrl: vf.framePreviews[0] || null,
          framePreviews: vf.framePreviews,
          resizedBlob: vf.primaryBlob,
          extraBlobs: vf.extraBlobs,
          localVisual: vf.localVisual
        };
      }

      const previewUrl = file.type.startsWith('image/') && !/heic|heif|tiff/i.test(file.type)
        ? URL.createObjectURL(file)
        : null;
      const { localVisual, resizedBlob, extraBlobs } = await analyzeImagePixelsLocally(file);
      return {
        isVideo: false,
        file,
        // Upload untouched lossless file when <= 18 MB so zero compression blur occurs!
        uploadPrimary: resizedBlob || file,
        uploadName: file.name,
        previewUrl,
        framePreviews: null,
        resizedBlob,
        extraBlobs,
        localVisual
      };
    }));
  } catch (err) {
    showStatus(`Media decode error: ${err.message}`, 'error');
    return;
  }

  const formData = new FormData();
  const localVisuals = [];
  prepped.forEach((p, idx) => {
    formData.append('photos', p.uploadPrimary, p.uploadName);
    p.extraBlobs.forEach((b, k) => formData.append(`extraFrames_${idx}`, b, `crop-${k + 1}.jpg`));
    localVisuals.push(p.localVisual);
  });

  formData.append('localVisualMeta', JSON.stringify(localVisuals));
  formData.append('visualScan', state.visionSettings.alwaysScan ? 'always' : 'auto');
  formData.append('analysisDepth', state.visionSettings.depth || 'deep');

  showStatus(`Analyzing store logos, architecture, sun/moon & OpenStreetMap ground truth...`, 'loading');

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: buildVisionHeaders(),
      body: formData
    });
    const payload = await res.json();
    if (res.status === 401 && payload.requiresAccessCode) {
      openVisionModal();
    }
    if (!res.ok) throw new Error(payload.error || `Server error (${res.status})`);

    let firstNewId = null;
    payload.results.forEach((data, idx) => {
      const id = state.nextId++;
      if (firstNewId === null) firstNewId = id;
      const s = prepped[idx];
      state.items.push({
        id,
        storageId: data.storageId || null,
        data,
        file: s.file,
        previewUrl: s.previewUrl || data.mediaUrl || null,
        framePreviews: s.framePreviews,
        resizedBlob: s.resizedBlob,
        extraBlobs: s.extraBlobs,
        marker: null,
        bearingLine: null,
        sunLine: null,
        shadowLine: null,
        aiCircle: null,
        pinNumber: null,
        activeCandidateIdx: 0,
        chatHistory: []
      });
    });

    state.selectedId = firstNewId ?? state.selectedId;
    revealWorkspaceMap();
    switchToPhotosTab();
    refreshPinMarkers();
    renderList();
    renderInspector();
    updateControls();
    setTimeout(() => {
      map.invalidateSize();
      fitAllPins();
    }, 120);
    fetchStorageSummary();

    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
    const firstResult = payload.results[0];
    const topCand = firstResult?.vision?.candidates?.[0];
    if (payload.count === 1 && !firstResult.hasLocation && topCand) {
      showStatus(
        `${topCand.flag || ''} ${topCand.placeName} — ${topCand.precisionPct}% precise (${topCand.precisionLabel}) • ${topCand.confidencePct}% confident (${elapsedSec}s)`,
        'success'
      );
    } else {
      showStatus(`Completed in ${elapsedSec}s: ${payload.locatedCount} of ${payload.count} item${payload.count === 1 ? '' : 's'} located.`, 'success');
    }
  } catch (err) {
    prepped.forEach(cleanupItemPreviews);
    showStatus(`Error: ${err.message}`, 'error');
  }
}

async function loadSamples() {
  loadSamplesBtn.disabled = true;
  showStatus('Loading 4 HD international EXIF sample photos...', 'loading');
  try {
    const res = await fetch('/api/samples', { headers: buildAccessHeaders() });
    const data = await res.json();
    if (!data.samples || data.samples.length === 0) throw new Error('No sample files found on server.');

    const files = await Promise.all(data.samples.map(async (sample) => {
      const imgRes = await fetch(sample.url);
      if (!imgRes.ok) return null;
      const blob = await imgRes.blob();
      return new File([blob], sample.filename, { type: 'image/jpeg' });
    }));

    await uploadFiles(files.filter(Boolean));
  } catch (err) {
    showStatus(`Failed to load samples: ${err.message}`, 'error');
  } finally {
    loadSamplesBtn.disabled = false;
  }
}

function clearSearchPin() {
  if (state.searchMarker) {
    map.removeLayer(state.searchMarker);
    state.searchMarker = null;
  }
  clearSearchBtn.classList.add('hidden');
  searchResultsDrawer.classList.add('hidden');
}

function plotSearchPin(lat, lon, title, addressText) {
  revealWorkspaceMap();
  if (state.searchMarker) map.removeLayer(state.searchMarker);
  const icon = L.divIcon({
    className: '',
    html: '<div class="search-marker"></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });

  state.searchMarker = L.marker([lat, lon], { icon, zIndexOffset: 600 }).addTo(map);
  state.searchMarker.bindPopup(`
    <div class="popup-box">
      <div class="popup-title">${escapeHtml(title)}</div>
      <div>${escapeHtml(addressText)}</div>
      <div class="popup-coords">${Number(lat).toFixed(6)}, ${Number(lon).toFixed(6)}</div>
    </div>
  `).openPopup();
  setTimeout(() => {
    map.invalidateSize();
    map.setView([lat, lon], 16, { animate: true });
    state.searchMarker?.openPopup();
  }, 90);
  clearSearchBtn.classList.remove('hidden');
}

async function handleSearch(e) {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (!q) return;

  showStatus(`Looking up "${q}"...`, 'loading');
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { headers: buildAccessHeaders() });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Search error (${res.status})`);

    if (data.mode === 'coordinates') {
      searchResultsDrawer.classList.add('hidden');
      const addr = data.address;
      plotSearchPin(
        data.coordinates.lat,
        data.coordinates.lon,
        `${addr?.flag || '📍'} Coordinate Lookup`,
        addr?.displayName || data.coordinates.dms
      );
      showStatus(`Resolved to ${addr?.country || 'location'}: ${addr?.displayName || data.coordinates.dms}`, 'success');
    } else if (data.results && data.results.length > 0) {
      searchResultsTitle.textContent = `Results (${data.results.length})`;
      searchResultsList.innerHTML = '';
      data.results.forEach((r) => {
        const li = document.createElement('li');
        li.textContent = `${r.flag ? `${r.flag} ` : ''}${r.displayName}`;
        li.addEventListener('click', () => {
          plotSearchPin(r.lat, r.lon, `${r.flag || '📍'} ${r.address?.landmark || r.address?.city || 'Search Result'}`, r.displayName);
        });
        searchResultsList.appendChild(li);
      });
      searchResultsDrawer.classList.remove('hidden');
      const first = data.results[0];
      plotSearchPin(first.lat, first.lon, `${first.flag || '📍'} ${first.address?.landmark || first.address?.city || 'Search Result'}`, first.displayName);
      showStatus(`Found ${data.results.length} matching place${data.results.length === 1 ? '' : 's'}.`, 'success');
    } else {
      searchResultsDrawer.classList.add('hidden');
      showStatus(`No results found for "${q}".`, 'error');
    }
  } catch (err) {
    showStatus(`Lookup error: ${err.message}`, 'error');
  }
}

// Offline OSINT Clue Deduction Lab
async function loadClueCatalog() {
  try {
    const res = await fetch('/api/clues/catalog', { headers: buildAccessHeaders() });
    const data = await res.json();
    clueCategories.innerHTML = '';
    state.clueCatalogById.clear();
    for (const c of (data.clues || [])) {
      state.clueCatalogById.set(c.id, c);
    }

    for (const cat of data.categories || []) {
      const card = document.createElement('div');
      card.className = 'clue-cat-card';
      const clues = (data.clues || []).filter((c) => c.category === cat.id);
      card.innerHTML = `
        <h3>${escapeHtml(cat.label)}</h3>
        <div class="clue-checkbox-list">
          ${clues.map((c) => `
            <label class="clue-item">
              <input type="checkbox" value="${escapeHtml(c.id)}" />
              <span>${escapeHtml(c.label)}<span class="clue-hint">${escapeHtml(c.hint)}</span></span>
            </label>
          `).join('')}
        </div>
      `;
      card.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener('change', () => {
          if (cb.checked) state.selectedClueIds.add(cb.value);
          else state.selectedClueIds.delete(cb.value);
          deduceFromSelectedClues();
        });
      });
      clueCategories.appendChild(card);
    }
  } catch (err) {
    clueCategories.innerHTML = `<div class="diagnostic-box">Could not load clue catalog: ${escapeHtml(err.message)}</div>`;
  }
}

async function deduceFromSelectedClues() {
  state.clueLayer.clearLayers();
  const clueIds = [...state.selectedClueIds];
  if (clueIds.length === 0) {
    clueMatchesBox.classList.add('hidden');
    clueMatchesList.innerHTML = '';
    updateLegendVisibility();
    return;
  }

  try {
    const res = await fetch('/api/clues/deduce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...buildAccessHeaders() },
      body: JSON.stringify({ clueIds })
    });
    const data = await res.json();
    const matches = data.matches || [];
    state.lastClueMatches = matches;
    clueMatchesList.innerHTML = '';
    clueMatchesCount.textContent = `${clueIds.length} clue${clueIds.length === 1 ? '' : 's'} active`;

    if (matches.length === 0) {
      clueMatchesList.innerHTML = '<li class="match-sub">No countries match this combination without contradictions.</li>';
      clueMatchesBox.classList.remove('hidden');
      updateLegendVisibility();
      return;
    }

    matches.forEach((m, idx) => {
      const li = document.createElement('li');
      li.className = 'clue-match-item';
      li.innerHTML = `
        <div class="match-top">
          <span>#${idx + 1} ${escapeHtml(m.flag)} ${escapeHtml(m.country)}</span>
          <span>${m.confidence}% conf • ${m.precisionPct || 25}% prec</span>
        </div>
        <div class="match-bar"><div class="match-bar-fill" style="width:${m.confidence}%;"></div></div>
        <div class="match-sub">General Area (±${m.radiusKm} km) • ${m.matchedClues.length} matched clue${m.matchedClues.length === 1 ? '' : 's'}</div>
        ${m.contradictingClues.length ? `<div class="match-contra">⚠ ${escapeHtml(m.contradictingClues[0])}</div>` : ''}
      `;
      li.addEventListener('click', () => {
        revealWorkspaceMap();
        setTimeout(() => {
          map.invalidateSize();
          map.setView([m.lat, m.lon], 5, { animate: true });
        }, 90);
      });
      clueMatchesList.appendChild(li);

      if (idx < 3) {
        const icon = L.divIcon({
          className: '',
          html: '<div class="clue-marker"></div>',
          iconSize: [18, 18],
          iconAnchor: [9, 9]
        });
        L.marker([m.lat, m.lon], { icon })
          .bindPopup(`<div class="popup-box"><div class="popup-title">${escapeHtml(m.flag)} ${escapeHtml(m.country)}</div><div>Confidence: ${m.confidence}% • Precision: ${m.precisionPct || 25}% (±${m.radiusKm} km)</div><div>${escapeHtml(m.matchedClues.slice(0, 3).join(' • '))}</div></div>`)
          .addTo(state.clueLayer);

        L.circle([m.lat, m.lon], {
          radius: (m.radiusKm || 300) * 1000,
          color: '#2dd4bf',
          fillColor: '#2dd4bf',
          fillOpacity: idx === 0 ? 0.14 : 0.06,
          weight: idx === 0 ? 2 : 1
        }).addTo(state.clueLayer);
      }
    });

    clueMatchesBox.classList.remove('hidden');
    updateLegendVisibility();
  } catch (err) {
    console.error(err);
  }
}

async function runSolarSolver() {
  state.solverLayer.clearLayers();
  const bearing = Number(solverBearing.value);
  const mode = solverMode.value;
  const dateVal = solverDate.value ? `${solverDate.value}:00Z` : new Date().toISOString();
  const elevVal = solverElevation.value.trim();
  const tolVal = Number(solverTolerance.value) || 12;

  const body = {
    date: dateVal,
    toleranceDeg: tolVal,
    observedSunElevation: elevVal ? Number(elevVal) : null
  };
  if (mode === 'shadow') body.observedShadowBearing = bearing;
  else body.observedSunAzimuth = bearing;

  try {
    const res = await fetch('/api/astronomy/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...buildAccessHeaders() },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    const matches = data.matches || [];

    if (matches.length === 0) {
      solverStatus.textContent = 'No daylight regions match that sun/shadow angle at this UTC time.';
      solverStatus.classList.remove('hidden');
      updateLegendVisibility();
      return;
    }

    matches.forEach((m) => {
      const opacity = Math.max(0.18, 0.72 - (m.errorDeg / Math.max(1, tolVal)) * 0.45);
      L.circleMarker([m.lat, m.lon], {
        radius: 6,
        color: '#f59e0b',
        fillColor: '#facc15',
        fillOpacity: opacity,
        weight: 1
      })
        .bindPopup(`<div class="popup-box"><div class="popup-title">Solar Match (${m.lat}°, ${m.lon}°)</div><div>Sun: ${m.solarAltitudeDeg}° elev, ${m.solarAzimuthDeg}° az</div><div>Shadow points: ${m.shadowBearingDeg}°</div></div>`)
        .addTo(state.solverLayer);
    });

    const bounds = L.latLngBounds(matches.map((m) => [m.lat, m.lon]));
    revealWorkspaceMap();
    setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(bounds.pad(0.2), { maxZoom: 5 });
    }, 90);

    solverStatus.textContent = `Plotted ${matches.length} matching corridor points.`;
    solverStatus.classList.remove('hidden');
    updateLegendVisibility();
  } catch (err) {
    solverStatus.textContent = `Solver error: ${err.message}`;
    solverStatus.classList.remove('hidden');
  }
}

// Vision Settings Modal
function syncModalFields() {
  const provider = visionProviderSelect.value;
  const spec = PROVIDER_DEFAULTS[provider] || PROVIDER_DEFAULTS.gemini;
  visionKeyField.classList.toggle('hidden', !spec.requiresKey);
  visionBaseUrlField.classList.toggle('hidden', provider !== 'ollama');
  visionModelInput.placeholder = spec.model;
  if (!visionModelInput.value.trim()) visionModelInput.value = spec.model;
}

function updateVisionButtonUI() {
  const cfg = getActiveVisionConfig();
  if (cfg) {
    visionStatusDot.classList.add('connected');
    visionBtnLabel.textContent = `AI Vision: ${cfg.label}`;
  } else {
    visionStatusDot.classList.remove('connected');
    visionBtnLabel.textContent = 'AI Vision: Setup';
  }
}

function openVisionModal() {
  if (visionAccessCodeField) {
    const showCode = state.requiresAccessCode || Boolean(state.visionSettings.accessCode);
    visionAccessCodeField.classList.toggle('hidden', !showCode);
    if (visionAccessCodeInput) visionAccessCodeInput.value = state.visionSettings.accessCode || '';
  }
  visionProviderSelect.value = state.visionSettings.provider || 'gemini';
  visionApiKey.value = state.visionSettings.apiKey || '';
  visionModelInput.value = state.visionSettings.model || PROVIDER_DEFAULTS[visionProviderSelect.value]?.model || 'gemini-3-flash-preview';
  if (visionDepthSelect) visionDepthSelect.value = state.visionSettings.depth || 'deep';
  visionBaseUrl.value = state.visionSettings.baseUrl || 'http://127.0.0.1:11434';
  visionAlwaysScan.checked = Boolean(state.visionSettings.alwaysScan);
  visionTestStatus.classList.add('hidden');
  syncModalFields();
  visionModal.classList.remove('hidden');
}

async function fetchEnvVisionConfig() {
  try {
    const res = await fetch('/api/config/vision');
    const data = await res.json();
    state.envVisionProvider = data.envConfiguredProvider || null;
    state.requiresAccessCode = Boolean(data.requiresAccessCode);

    const allowedIds = new Set((data.providers || []).map((p) => p.id));
    const ollamaOpt = visionProviderSelect?.querySelector('option[value="ollama"]');
    if (ollamaOpt && allowedIds.size > 0 && !allowedIds.has('ollama')) {
      ollamaOpt.hidden = true;
      if (state.visionSettings.provider === 'ollama') {
        state.visionSettings.provider = 'gemini';
      }
    }
  } catch {
    state.envVisionProvider = null;
  }
  updateVisionButtonUI();
}

async function handleVisionTest() {
  visionTestStatus.className = 'status-banner loading';
  visionTestStatus.textContent = 'Testing connection...';
  visionTestStatus.classList.remove('hidden');

  const override = {
    provider: visionProviderSelect.value,
    apiKey: visionApiKey.value.trim(),
    model: visionModelInput.value.trim(),
    baseUrl: visionBaseUrl.value.trim(),
    depth: visionDepthSelect ? visionDepthSelect.value : 'deep',
    accessCode: visionAccessCodeInput ? visionAccessCodeInput.value.trim() : ''
  };

  try {
    const res = await fetch('/api/vision/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...buildVisionHeaders(override) },
      body: JSON.stringify(override)
    });
    const data = await res.json();
    visionTestStatus.className = `status-banner ${data.ok ? 'success' : 'error'}`;
    visionTestStatus.textContent = data.ok ? data.message : (data.error || 'Connection failed');
  } catch (err) {
    visionTestStatus.className = 'status-banner error';
    visionTestStatus.textContent = err.message;
  }
}

// Export
function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportJson() {
  const records = state.items.map(({ data }) => ({ ...data, thumbnailDataUrl: undefined }));
  downloadBlob(JSON.stringify(records, null, 2), 'photo-locations.json', 'application/json');
}

function csvCell(val) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

function exportCsv() {
  const headers = [
    'filename', 'hasLocation', 'locationSource', 'grounded', 'precision_pct', 'precision_label', 'confidence_pct',
    'latitude', 'longitude', 'dms', 'radius_km', 'general_area', 'displayName', 'city', 'region', 'postcode',
    'country', 'countryCode', 'matched_brands', 'cameraMake', 'cameraModel', 'takenAt', 'diagnostic'
  ];
  const rows = state.items.map(({ data: d }) => {
    const topAi = d.vision?.candidates?.[0];
    const brands = (d.vision?.matchedBrands || []).map((b) => b.name).join('; ');
    return [
      d.filename,
      d.hasLocation,
      d.locationSource || '',
      topAi?.grounding?.verified ? 'yes' : 'no',
      d.hasLocation ? 99 : (topAi?.precisionPct ?? ''),
      d.hasLocation ? 'Exact GPS' : (topAi?.precisionLabel || ''),
      d.hasLocation ? 100 : (topAi?.confidencePct ?? ''),
      d.coordinates?.lat ?? topAi?.lat ?? '',
      d.coordinates?.lon ?? topAi?.lon ?? '',
      d.coordinates?.dms || topAi?.coordinates?.dms || '',
      d.hasLocation ? 0 : (topAi?.radiusKm ?? ''),
      topAi?.generalArea || '',
      d.address?.displayName || '',
      d.address?.city || '',
      d.address?.region || '',
      d.address?.postcode || '',
      d.address?.country || '',
      d.address?.countryCode || '',
      brands,
      d.camera?.make || '',
      d.camera?.model || '',
      d.timestamp?.takenAt || '',
      d.diagnostic || ''
    ].map(csvCell).join(',');
  });

  downloadBlob([headers.join(','), ...rows].join('\r\n'), 'photo-locations.csv', 'text/csv;charset=utf-8');
}

// Event bindings
closeLightboxBtn.addEventListener('click', () => lightboxModal.classList.add('hidden'));
lightboxModal.addEventListener('click', (e) => {
  if (e.target === lightboxModal) lightboxModal.classList.add('hidden');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    lightboxModal.classList.add('hidden');
    visionModal.classList.add('hidden');
    trainingModal.classList.add('hidden');
    storageModal.classList.add('hidden');
    globalChatDrawer?.classList.add('hidden');
  }
});

// Always-On Light Gemini Chat Drawer (works with OR without a photo!)
function getActiveChatContext() {
  const item = state.items.find((i) => i.id === state.selectedId) || null;
  return {
    item,
    history: item ? (item.chatHistory = item.chatHistory || []) : state.standaloneChatHistory
  };
}

function renderGlobalChat() {
  if (!globalChatMessages) return;
  const { item, history } = getActiveChatContext();
  if (globalChatContextPill) {
    globalChatContextPill.textContent = item
      ? `Investigating: ${item.data.filename} • gemini-3.5-flash-lite`
      : 'Always-on detective mode (no photo needed) • gemini-3.5-flash-lite';
  }

  if (!history || history.length === 0) {
    globalChatMessages.innerHTML = `
      <div class="chat-bubble assistant">
        <div><strong>Hi! I'm Light Gemini (3.5 Flash Lite).</strong><br/>Ask me anything at any time—even before uploading a photo! Describe store signs, bricks, postcodes, road markings, or sun shadows and I'll search OpenStreetMap &amp; Wikipedia live and plot clickable pins on the Satellite Map.</div>
      </div>
    `;
    return;
  }

  globalChatMessages.innerHTML = history.map((m) => `
    <div class="chat-bubble ${m.role === 'user' ? 'user' : 'assistant'}">
      <div>${escapeHtml(m.text)}</div>
      ${m.suggestedLocations?.length ? `
        <div class="chat-suggested-locs">
          ${m.suggestedLocations.map((loc) => `
            <button type="button" class="chat-loc-pill global-chat-loc-btn" data-chat-lat="${loc.lat}" data-chat-lon="${loc.lon}" data-chat-label="${escapeHtml(loc.placeName)}" data-chat-sub="${escapeHtml(loc.generalArea || loc.reasoning || '')}">
              🛰️ ${escapeHtml(loc.flag || '')} <strong>${escapeHtml(loc.placeName)}</strong> — ${loc.precisionPct ?? 50}% prec (${escapeHtml(formatRadius(loc.radiusKm))})
            </button>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `).join('');

  for (const btn of globalChatMessages.querySelectorAll('.global-chat-loc-btn')) {
    btn.addEventListener('click', () => {
      const lat = Number(btn.getAttribute('data-chat-lat'));
      const lon = Number(btn.getAttribute('data-chat-lon'));
      const label = btn.getAttribute('data-chat-label') || 'Light Gemini Match';
      const sub = btn.getAttribute('data-chat-sub') || '';
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        plotSearchPin(lat, lon, `🛰️ ${label}`, sub);
        if (window.innerWidth <= 960) {
          globalChatDrawer?.classList.add('hidden');
          mapPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  }
  globalChatMessages.scrollTop = globalChatMessages.scrollHeight;
}

function openGlobalChat() {
  renderGlobalChat();
  globalChatDrawer?.classList.remove('hidden');
  setTimeout(() => globalChatInput?.focus(), 60);
}

async function sendAlwaysOnChatMessage(userMessage) {
  const cleanMsg = String(userMessage || '').trim();
  if (!cleanMsg) return;
  if (!getActiveVisionConfig()) {
    openVisionModal();
    return;
  }

  const { item, history } = getActiveChatContext();
  if (item) {
    if (globalChatSend) {
      globalChatSend.disabled = true;
      globalChatSend.textContent = '...';
    }
    try {
      await sendLightGeminiChat(item, cleanMsg);
      renderGlobalChat();
    } finally {
      if (globalChatSend) {
        globalChatSend.disabled = false;
        globalChatSend.textContent = 'Ask';
      }
    }
    return;
  }

  // Standalone Light Gemini Research Chat (no photo uploaded yet!)
  history.push({ role: 'user', text: cleanMsg });
  renderGlobalChat();

  if (globalChatSend) {
    globalChatSend.disabled = true;
    globalChatSend.textContent = '...';
  }

  try {
    const form = new FormData();
    form.append('message', cleanMsg);
    form.append('history', JSON.stringify(history.slice(-6).map((m) => ({ role: m.role, text: m.text }))));

    const res = await fetch('/api/chat-research', {
      method: 'POST',
      headers: buildVisionHeaders(),
      body: form
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

    history.push({
      role: 'assistant',
      text: payload.reply,
      suggestedLocations: payload.suggestedLocations || [],
      webHits: payload.webHits || []
    });
    renderGlobalChat();
  } catch (err) {
    history.push({ role: 'assistant', text: `Research error: ${err.message}` });
    renderGlobalChat();
  } finally {
    if (globalChatSend) {
      globalChatSend.disabled = false;
      globalChatSend.textContent = 'Ask';
    }
  }
}

async function applyManualCluesToAI() {
  const checkedLabels = [...state.selectedClueIds]
    .map((id) => state.clueCatalogById.get(id)?.label || id);
  const customNotes = (manualClueNotesInput?.value || '').trim();

  if (checkedLabels.length === 0 && !customNotes) {
    showStatus('Check at least one clue or type what you see in the photo first.', 'error');
    return;
  }

  const promptParts = ['USER MANUAL CLUE ADJUSTMENTS — Re-evaluate the location carefully using what I personally observe:'];
  if (checkedLabels.length > 0) {
    promptParts.push(`Confirmed visual clues I see: ${checkedLabels.join('; ')}.`);
  }
  if (customNotes) {
    promptParts.push(`My specific observations / corrections: "${customNotes}".`);
  }
  promptParts.push('Search OpenStreetMap & Wikipedia for matching places and give me 3-5 distinct candidate locations with exact coordinates and precision %.');

  openGlobalChat();
  await sendAlwaysOnChatMessage(promptParts.join(' '));
}

// Persistent Storage Vault helpers
async function fetchStorageSummary() {
  try {
    const res = await fetch('/api/storage/summary', { headers: buildAccessHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    state.storageSummary = data;
    if (storageCountEl) storageCountEl.textContent = String(data.totalScans || 0);
    return data;
  } catch {
    return null;
  }
}

function hydrateSavedRecord(record) {
  if (!record?.id || !record?.data) return null;
  const existing = state.items.find((i) => i.storageId === record.id);
  if (existing) {
    existing.data = record.data;
    existing.chatHistory = Array.isArray(record.chatHistory) ? record.chatHistory : existing.chatHistory || [];
    existing.feedbackVerdict = record.feedbackVerdict || existing.feedbackVerdict || null;
    return existing;
  }
  const id = state.nextId++;
  const item = {
    id,
    storageId: record.id,
    data: record.data,
    file: null,
    previewUrl: record.mediaUrl || record.data.mediaUrl || record.data.thumbnailDataUrl || null,
    framePreviews: null,
    resizedBlob: null,
    extraBlobs: [],
    marker: null,
    bearingLine: null,
    sunLine: null,
    shadowLine: null,
    aiCircle: null,
    pinNumber: null,
    activeCandidateIdx: 0,
    chatHistory: Array.isArray(record.chatHistory) ? record.chatHistory : [],
    feedbackVerdict: record.feedbackVerdict || null
  };
  state.items.push(item);
  return item;
}

async function loadSavedScanIntoWorkspace(storageId, panToMap = true) {
  try {
    const res = await fetch(`/api/storage/scans/${encodeURIComponent(storageId)}`, { headers: buildAccessHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const record = await res.json();
    const item = hydrateSavedRecord(record);
    if (!item) return null;
    state.selectedId = item.id;
    refreshPinMarkers();
    renderList();
    renderInspector();
    updateControls();
    if (panToMap) selectItem(item.id, true);
    return item;
  } catch (err) {
    showStatus(`Could not load saved scan: ${err.message}`, 'error');
    return null;
  }
}

async function restoreSavedScansFromVault(limit = 12, quiet = true) {
  const summary = await fetchStorageSummary();
  const list = (summary?.recentScans || []).slice(0, limit);
  if (list.length === 0) return;

  const records = await Promise.all(list.map(async (s) => {
    try {
      const r = await fetch(`/api/storage/scans/${encodeURIComponent(s.id)}`, { headers: buildAccessHeaders() });
      return r.ok ? r.json() : null;
    } catch {
      return null;
    }
  }));

  let added = 0;
  for (const rec of records) {
    if (rec && hydrateSavedRecord(rec)) added++;
  }
  if (added > 0) {
    if (!state.selectedId && state.items[0]) state.selectedId = state.items[0].id;
    revealWorkspaceMap();
    refreshPinMarkers();
    renderList();
    renderInspector();
    updateControls();
    setTimeout(() => {
      map.invalidateSize();
      fitAllPins();
    }, 100);
    if (!quiet) {
      showStatus(`Loaded ${added} saved scan${added === 1 ? '' : 's'} & chat history from Vault.`, 'success');
    }
  }
}

function renderStorageModal() {
  const s = state.storageSummary || { totalScans: 0, totalChatMessages: 0, totalSearches: 0, totalTrainingLessons: 0, diskBytes: 0, recentScans: [], recentSearches: [] };
  if (storageStatsBar) {
    storageStatsBar.innerHTML = `
      <div class="t-stat"><strong>${s.totalScans || 0}</strong><span>Scans</span></div>
      <div class="t-stat"><strong style="color:#38bdf8;">${s.totalChatMessages || 0}</strong><span>Chat Msgs</span></div>
      <div class="t-stat"><strong style="color:#34d399;">${s.totalTrainingLessons || 0}</strong><span>Trained</span></div>
      <div class="t-stat"><strong style="color:#a78bfa;">${s.totalSearches || 0}</strong><span>Searches</span></div>
      <div class="t-stat"><strong style="color:#fbbf24;">${formatBytes(s.diskBytes || 0)}</strong><span>Disk Used</span></div>
    `;
  }

  vaultTabScans?.classList.toggle('active', state.vaultTab === 'scans');
  vaultTabSearches?.classList.toggle('active', state.vaultTab === 'searches');

  const q = (storageSearchInput?.value || '').trim().toLowerCase();
  storageEntriesList.innerHTML = '';

  if (state.vaultTab === 'searches') {
    const searches = (s.recentSearches || []).filter((item) => !q || `${item.query} ${item.label}`.toLowerCase().includes(q));
    if (searches.length === 0) {
      storageEntriesList.innerHTML = '<li class="empty-state">No saved searches yet. Search any address, postcode, or coordinate in the top bar!</li>';
      return;
    }
    for (const sr of searches) {
      const li = document.createElement('li');
      li.className = 'storage-entry-row';
      li.innerHTML = `
        <div class="storage-entry-left">
          <div class="storage-entry-meta">
            <div class="storage-entry-title">${escapeHtml(sr.flag || '🔍')} ${escapeHtml(sr.query)}</div>
            <div class="storage-entry-sub">${escapeHtml(sr.label || '')} • ${new Date(sr.createdAt).toLocaleString()}</div>
          </div>
        </div>
        <div class="storage-entry-actions">
          ${sr.lat !== null && sr.lon !== null ? '<button type="button" class="btn btn-secondary btn-xs vault-jump-btn">Map</button>' : ''}
          <button type="button" class="remove-btn" title="Delete search">✕</button>
        </div>
      `;
      li.querySelector('.storage-entry-left')?.addEventListener('click', () => {
        if (sr.lat !== null && sr.lon !== null) {
          plotSearchPin(sr.lat, sr.lon, sr.query, sr.label || '');
          storageModal.classList.add('hidden');
        }
      });
      li.querySelector('.vault-jump-btn')?.addEventListener('click', () => {
        plotSearchPin(sr.lat, sr.lon, sr.query, sr.label || '');
        storageModal.classList.add('hidden');
      });
      li.querySelector('.remove-btn')?.addEventListener('click', async () => {
        await fetch(`/api/storage/searches/${encodeURIComponent(sr.id)}`, { method: 'DELETE', headers: buildAccessHeaders() });
        await fetchStorageSummary();
        renderStorageModal();
      });
      storageEntriesList.appendChild(li);
    }
    return;
  }

  const scans = (s.recentScans || []).filter((item) => {
    if (!q) return true;
    const hay = [item.filename, item.placeName, item.generalArea, item.countryCode, ...(item.brands || [])].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  if (scans.length === 0) {
    storageEntriesList.innerHTML = '<li class="empty-state">No saved scans match yet. Drop any photo or video to save it automatically to persistent storage!</li>';
    return;
  }

  for (const sc of scans) {
    const li = document.createElement('li');
    li.className = 'storage-entry-row';
    li.innerHTML = `
      <div class="storage-entry-left">
        ${sc.mediaUrl ? `<img class="storage-thumb" src="${escapeHtml(sc.mediaUrl)}" alt="${escapeHtml(sc.filename)}" loading="lazy" />` : '<div class="storage-thumb" style="display:flex;align-items:center;justify-content:center;font-size:10px;color:#64748b;">IMG</div>'}
        <div class="storage-entry-meta">
          <div class="storage-entry-title">${escapeHtml(sc.flag || '📍')} ${escapeHtml(sc.placeName || sc.filename)}</div>
          <div class="storage-entry-sub">${escapeHtml(sc.filename)}${sc.generalArea ? ` • ${escapeHtml(sc.generalArea)}` : ''} • ${new Date(sc.createdAt).toLocaleString()}</div>
          <div class="storage-entry-tags">
            ${sc.precisionPct != null ? `<span class="badge badge-grounded">${sc.precisionPct}% prec</span>` : ''}
            ${sc.chatCount > 0 ? `<span class="badge badge-ai">💬 ${sc.chatCount} msgs</span>` : ''}
            ${sc.verdict ? `<span class="badge badge-ok">🎓 ${escapeHtml(sc.verdict)}</span>` : ''}
            ${sc.brands?.length ? `<span class="badge badge-brand">${escapeHtml(sc.brands.slice(0, 2).join(', '))}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="storage-entry-actions">
        <button type="button" class="btn btn-secondary btn-xs vault-open-btn">Open</button>
        <button type="button" class="remove-btn" title="Delete permanently from storage">✕</button>
      </div>
    `;
    const openFn = async () => {
      await loadSavedScanIntoWorkspace(sc.id, true);
      storageModal.classList.add('hidden');
    };
    li.querySelector('.storage-entry-left')?.addEventListener('click', openFn);
    li.querySelector('.vault-open-btn')?.addEventListener('click', openFn);
    li.querySelector('.remove-btn')?.addEventListener('click', async () => {
      await fetch(`/api/storage/scans/${encodeURIComponent(sc.id)}`, { method: 'DELETE', headers: buildAccessHeaders() });
      const activeIdx = state.items.findIndex((x) => x.storageId === sc.id);
      if (activeIdx >= 0) removeItem(state.items[activeIdx].id);
      await fetchStorageSummary();
      renderStorageModal();
    });
    storageEntriesList.appendChild(li);
  }
}

if (storageModalBtn) {
  storageModalBtn.addEventListener('click', async () => {
    await fetchStorageSummary();
    renderStorageModal();
    storageModal.classList.remove('hidden');
  });
}
if (closeStorageModal) {
  closeStorageModal.addEventListener('click', () => storageModal.classList.add('hidden'));
}
if (storageModal) {
  storageModal.addEventListener('click', (e) => {
    if (e.target === storageModal) storageModal.classList.add('hidden');
  });
}
if (storageSearchInput) {
  storageSearchInput.addEventListener('input', () => renderStorageModal());
}
if (vaultTabScans) {
  vaultTabScans.addEventListener('click', () => {
    state.vaultTab = 'scans';
    renderStorageModal();
  });
}
if (vaultTabSearches) {
  vaultTabSearches.addEventListener('click', () => {
    state.vaultTab = 'searches';
    renderStorageModal();
  });
}
if (storageRestoreAllBtn) {
  storageRestoreAllBtn.addEventListener('click', async () => {
    await restoreSavedScansFromVault(25, false);
    storageModal.classList.add('hidden');
  });
}
if (storageBackupBtn) {
  storageBackupBtn.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/storage/export', { headers: buildAccessHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      downloadBlob(text, `geoforensics-private-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      showStatus('Downloaded private backup of your encrypted scans, chats, searches, and training lessons.', 'success');
    } catch (err) {
      showStatus(`Backup failed: ${err.message}`, 'error');
    }
  });
}
if (storageClearBtn) {
  storageClearBtn.addEventListener('click', async () => {
    if (!window.confirm('Permanently delete all saved scans and chats from storage? (Your trained lessons are kept.)')) return;
    await fetch('/api/storage/scans', { method: 'DELETE', headers: buildAccessHeaders() });
    await fetchStorageSummary();
    renderStorageModal();
    showStatus('Cleared saved scans from Storage Vault.', 'success');
  });
}

if (trainingModalBtn) {
  trainingModalBtn.addEventListener('click', async () => {
    await fetchTrainingStats();
    renderTrainingModal();
    trainingModal.classList.remove('hidden');
  });
}
if (closeTrainingModal) {
  closeTrainingModal.addEventListener('click', () => trainingModal.classList.add('hidden'));
}
if (trainingModal) {
  trainingModal.addEventListener('click', (e) => {
    if (e.target === trainingModal) trainingModal.classList.add('hidden');
  });
}
for (const presetBtn of document.querySelectorAll('[data-preset-model]')) {
  presetBtn.addEventListener('click', () => {
    const m = presetBtn.getAttribute('data-preset-model');
    if (m) {
      visionProviderSelect.value = 'gemini';
      visionModelInput.value = m;
      syncModalFields();
    }
  });
}

tabPhotos.addEventListener('click', switchToPhotosTab);
tabClues.addEventListener('click', switchToCluesTab);

hideMapBtn?.addEventListener('click', hideWorkspaceMap);
inspectorAdjustCluesBtn?.addEventListener('click', () => {
  switchToCluesTab();
  manualClueNotesInput?.focus();
});

applyManualCluesAiBtn?.addEventListener('click', applyManualCluesToAI);
plotManualCluesMapBtn?.addEventListener('click', async () => {
  await deduceFromSelectedClues();
  if (state.lastClueMatches.length > 0) {
    const top = state.lastClueMatches[0];
    revealWorkspaceMap();
    setTimeout(() => {
      map.invalidateSize();
      map.setView([top.lat, top.lon], 5, { animate: true });
    }, 90);
  } else {
    showStatus('Check one or more visual clues below to plot matching regions on the Satellite Map.', 'error');
  }
});

globalChatOpenBtn?.addEventListener('click', openGlobalChat);
heroOpenChatBtn?.addEventListener('click', openGlobalChat);
floatingChatFab?.addEventListener('click', openGlobalChat);
closeGlobalChatBtn?.addEventListener('click', () => globalChatDrawer?.classList.add('hidden'));
globalChatClearBtn?.addEventListener('click', () => {
  const { item } = getActiveChatContext();
  if (item) item.chatHistory = [];
  else state.standaloneChatHistory = [];
  renderGlobalChat();
  if (item) renderInspector();
});
globalChatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = globalChatInput?.value.trim();
  if (!msg) return;
  if (globalChatInput) globalChatInput.value = '';
  sendAlwaysOnChatMessage(msg);
});
for (const chip of document.querySelectorAll('.global-chat-chip')) {
  chip.addEventListener('click', () => {
    const q = chip.getAttribute('data-q') || '';
    if (q) sendAlwaysOnChatMessage(q);
  });
}

// Mobile Quick-View Switcher bindings
for (const mqBtn of document.querySelectorAll('.mq-btn')) {
  mqBtn.addEventListener('click', () => {
    document.querySelectorAll('.mq-btn').forEach((b) => b.classList.remove('active'));
    mqBtn.classList.add('active');
    const mode = mqBtn.getAttribute('data-mq');
    if (mode === 'map') {
      revealWorkspaceMap();
      mapPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (mode === 'details') {
      switchToPhotosTab();
      (inspector && !inspector.classList.contains('hidden') ? inspector : sidebarPanelEl)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (mode === 'clues') {
      switchToCluesTab();
      sidebarPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (mode === 'chat') {
      openGlobalChat();
    }
  });
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  if (fileInput.files?.length) {
    uploadFiles(fileInput.files);
    fileInput.value = '';
  }
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
});

loadSamplesBtn.addEventListener('click', loadSamples);
clearAllBtn.addEventListener('click', clearAll);
closeInspectorBtn.addEventListener('click', () => {
  state.selectedId = null;
  refreshPinMarkers();
  renderList();
  renderInspector();
});
exportJsonBtn.addEventListener('click', exportJson);
exportCsvBtn.addEventListener('click', exportCsv);
fitAllBtn.addEventListener('click', fitAllPins);
clearSearchBtn.addEventListener('click', clearSearchPin);
clearOverlaysBtn.addEventListener('click', () => {
  state.solverLayer.clearLayers();
  state.clueLayer.clearLayers();
  state.similarLayer.clearLayers();
  state.altCandidatesLayer.clearLayers();
  solverStatus.classList.add('hidden');
  updateLegendVisibility();
});
closeSearchDrawer.addEventListener('click', () => searchResultsDrawer.classList.add('hidden'));
searchForm.addEventListener('submit', handleSearch);

solverBearing.addEventListener('input', () => {
  const b = Number(solverBearing.value);
  solverBearingLabel.textContent = `${b}° (${bearingToCardinal(b)})`;
});
runSolverBtn.addEventListener('click', runSolarSolver);
clearSolverBtn.addEventListener('click', () => {
  state.solverLayer.clearLayers();
  solverStatus.classList.add('hidden');
  updateLegendVisibility();
});
usePhotoTimeBtn.addEventListener('click', () => {
  const item = state.items.find((i) => i.id === state.selectedId) || state.items[0];
  const takenAt = item?.data?.timestamp?.takenAt;
  if (takenAt) {
    const d = new Date(takenAt);
    if (!Number.isNaN(d.getTime())) {
      solverDate.value = d.toISOString().slice(0, 16);
      solverStatus.textContent = `Loaded timestamp from ${item.data.filename}`;
      solverStatus.classList.remove('hidden');
      return;
    }
  }
  solverStatus.textContent = 'No photo timestamp selected yet.';
  solverStatus.classList.remove('hidden');
});

resetCluesBtn.addEventListener('click', () => {
  state.selectedClueIds.clear();
  clueCategories.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
  deduceFromSelectedClues();
});

visionSettingsBtn.addEventListener('click', openVisionModal);
closeVisionModal.addEventListener('click', () => visionModal.classList.add('hidden'));
visionModal.addEventListener('click', (e) => {
  if (e.target === visionModal) visionModal.classList.add('hidden');
});
visionProviderSelect.addEventListener('change', () => {
  const spec = PROVIDER_DEFAULTS[visionProviderSelect.value];
  visionModelInput.value = spec.model;
  syncModalFields();
});
visionTestBtn.addEventListener('click', handleVisionTest);
visionSaveBtn.addEventListener('click', () => {
  state.visionSettings = {
    provider: visionProviderSelect.value,
    apiKey: visionApiKey.value.trim(),
    model: visionModelInput.value.trim() || PROVIDER_DEFAULTS[visionProviderSelect.value].model,
    baseUrl: visionBaseUrl.value.trim() || 'http://127.0.0.1:11434',
    depth: visionDepthSelect ? visionDepthSelect.value : 'deep',
    alwaysScan: visionAlwaysScan.checked,
    accessCode: visionAccessCodeInput ? visionAccessCodeInput.value.trim() : ''
  };
  saveVisionSettings();
  loadClueCatalog();
  visionModal.classList.add('hidden');
  renderInspector();
  showStatus(getActiveVisionConfig() ? `AI Vision active: ${getActiveVisionConfig().label}` : 'Settings saved.', 'success');
});
visionClearBtn.addEventListener('click', () => {
  state.visionSettings = {
    provider: 'gemini',
    apiKey: '',
    model: 'gemini-3-flash-preview',
    baseUrl: 'http://127.0.0.1:11434',
    depth: 'deep',
    alwaysScan: false,
    accessCode: ''
  };
  visionApiKey.value = '';
  if (visionAccessCodeInput) visionAccessCodeInput.value = '';
  visionAlwaysScan.checked = false;
  if (visionDepthSelect) visionDepthSelect.value = 'deep';
  saveVisionSettings();
  visionTestStatus.classList.add('hidden');
  renderInspector();
});

updateControls();
fetchEnvVisionConfig();
fetchTrainingStats();
fetchStorageSummary();
renderGlobalChat();
loadClueCatalog();
