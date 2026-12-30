const VISION_STORAGE_KEY = 'ipl_vision_settings_v1';

const PROVIDER_DEFAULTS = {
  gemini: { label: 'Gemini', model: 'gemini-3-flash-preview', requiresKey: true, baseUrl: '' },
  openai: { label: 'OpenAI', model: 'gpt-4o-mini', requiresKey: true, baseUrl: '' },
  openrouter: { label: 'OpenRouter', model: 'google/gemini-2.5-flash', requiresKey: true, baseUrl: '' },
  ollama: { label: 'Ollama', model: 'llama3.2-vision', requiresKey: false, baseUrl: 'http://127.0.0.1:11434' }
};

const state = {
  items: [], // { id, data, file, previewUrl, resizedBlob, extraBlobs, framePreviews, marker, bearingLine, sunLine, shadowLine, aiCircle, pinNumber, activeCandidateIdx }
  selectedId: null,
  searchMarker: null,
  solverLayer: null,
  clueLayer: null,
  selectedClueIds: new Set(),
  nextId: 1,
  envVisionProvider: null,
  requiresAccessCode: false,
  visionSettings: loadVisionSettings()
};

function loadVisionSettings() {
  try {
    const raw = localStorage.getItem(VISION_STORAGE_KEY);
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
    if (provider === 'gemini' && (model === 'gemini-2.5-flash' || model === 'gemini-3.5-flash-lite')) {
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
  return null;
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
    const hasCustomBrowserConfig = Boolean(state.visionSettings.apiKey.trim()) || state.visionSettings.provider === 'ollama';
    if (!hasCustomBrowserConfig && state.envVisionProvider) {
      return baseHeaders;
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

// Initialize Leaflet map with 3 base layers
const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
});

const cartoLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  maxZoom: 20,
  attribution: '&copy; OpenStreetMap &copy; CARTO'
});

const satelliteLayer = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri'
  }
);

const map = L.map('map', {
  center: [22, 10],
  zoom: 2,
  layers: [cartoLayer]
});

L.control.layers({
  'Carto Voyager': cartoLayer,
  'OpenStreetMap': osmLayer,
  'Satellite (Esri)': satelliteLayer
}, {}, { position: 'topright' }).addTo(map);

state.solverLayer = L.layerGroup().addTo(map);
state.clueLayer = L.layerGroup().addTo(map);

const nowIso = new Date().toISOString().slice(0, 16);
solverDate.value = nowIso;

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
  statusBanner.classList.remove('hidden', 'error', 'success');
  if (type === 'error') statusBanner.classList.add('error');
  if (type === 'success') statusBanner.classList.add('success');
}

function hideStatus() {
  statusBanner.classList.add('hidden');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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

function analyzeDrawablePixels(drawable, srcWidth, srcHeight) {
  const sampleW = 120;
  const sampleH = Math.max(40, Math.round((srcHeight / Math.max(1, srcWidth)) * sampleW));
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleW;
  sampleCanvas.height = sampleH;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  sCtx.drawImage(drawable, 0, 0, sampleW, sampleH);
  const { data } = sCtx.getImageData(0, 0, sampleW, sampleH);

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
      const i = (y * sampleW + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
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

      if (y < sampleH * 0.6 && b > r + 15 && b > g - 10 && lum > 110) {
        skyCount++;
      } else if (y >= sampleH * 0.45 && b > r + 22 && b >= g - 5 && lum <= 145) {
        waterCount++;
      } else if (g > r + 10 && g > b + 12 && sat > 0.18) {
        vegCount++;
      } else if (r > g + 16 && r > b + 28 && g > b && sat > 0.22 && lum > 50 && lum < 215) {
        brickCount++;
      } else if (sat < 0.14 && lum > 65 && lum < 205) {
        stoneCount++;
      }
    }
  }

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
    lighting,
    avgBrightness: Math.round(avgLum),
    lightHotspot: `${hotspotHorizontal} (${hyPct}% from top)`,
    shadowFall,
    palette: {
      skyPct: pct(skyCount),
      vegetationPct: pct(vegCount),
      brickWarmPct: pct(brickCount),
      stoneConcretePct: pct(stoneCount),
      waterPct: pct(waterCount)
    }
  };
}

function cropDrawableToBlob(drawable, sx, sy, sw, sh, maxDim = 1400, quality = 0.9) {
  const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = dw;
  c.height = dh;
  c.getContext('2d').drawImage(drawable, sx, sy, sw, sh, 0, 0, dw, dh);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}

/**
 * Offline client-side pixel telemetry + 2048px full frame + native-pixel detail zoom crops.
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

    const localVisual = analyzeDrawablePixels(img, img.width, img.height);
    const resizedBlob = await cropDrawableToBlob(img, 0, 0, img.width, img.height, 2048, 0.9);

    // Extract 2 native-resolution 1:1 detail zoom crops for crisp OCR (house numbers, signs, plates, sockets)
    const extraBlobs = [];
    if (Math.max(img.width, img.height) >= 700) {
      const upperSignCrop = await cropDrawableToBlob(
        img,
        Math.round(img.width * 0.14),
        Math.round(img.height * 0.02),
        Math.round(img.width * 0.72),
        Math.round(img.height * 0.46),
        1400,
        0.92
      );
      const centerDetailCrop = await cropDrawableToBlob(
        img,
        Math.round(img.width * 0.14),
        Math.round(img.height * 0.28),
        Math.round(img.width * 0.72),
        Math.round(img.height * 0.50),
        1400,
        0.92
      );
      if (upperSignCrop) extraBlobs.push(upperSignCrop);
      if (centerDetailCrop) extraBlobs.push(centerDetailCrop);
    }

    return { localVisual, resizedBlob, extraBlobs };
  } catch {
    return { localVisual: null, resizedBlob: null, extraBlobs: [] };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Extracts 4 high-res keyframes across a video (.mp4 / .webm / .mov) in the browser.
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

    for (let i = 0; i < fractions.length; i++) {
      const targetTime = Math.min(Math.max(0, duration * fractions[i]), Math.max(0, duration - 0.05));
      await new Promise((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = targetTime;
      });

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      if (i === 0) {
        localVisual = {
          ...analyzeDrawablePixels(video, vw, vh),
          mediaType: 'video',
          originalFilename: file.name,
          originalMimeType: file.type || 'video/mp4',
          originalSizeBytes: file.size
        };
      }

      const blob = await cropDrawableToBlob(video, 0, 0, vw, vh, 1600, 0.88);
      if (blob) {
        blobs.push(blob);
        framePreviews.push(URL.createObjectURL(blob));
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
    return { lat: item.data.coordinates.lat, lon: item.data.coordinates.lon, isAi: false, radiusKm: 0 };
  }
  const cands = item.data.vision?.candidates || [];
  const chosen = cands[item.activeCandidateIdx || 0] || cands[0];
  if (chosen && typeof chosen.lat === 'number' && typeof chosen.lon === 'number') {
    return { lat: chosen.lat, lon: chosen.lon, isAi: true, radiusKm: chosen.radiusKm || 50 };
  }
  return null;
}

function createPinIcon(pinNumber, selected = false, isAi = false) {
  const cls = `photo-marker${isAi ? ' ai-pin' : ''}${selected ? ' selected' : ''}`;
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
    const { lat, lon, isAi, radiusKm } = coords;

    const marker = L.marker([lat, lon], {
      icon: createPinIcon(pinIdx, isSelected, isAi),
      zIndexOffset: isSelected ? 500 : 100
    }).addTo(map);

    const addr = item.data.address;
    const activeCand = (item.data.vision?.candidates || [])[item.activeCandidateIdx || 0];
    const placeLabel = isAi
      ? `${activeCand?.grounding?.verified ? '✓ Verified: ' : 'AI Estimate: '}${activeCand?.placeName || ''}`
      : (addr ? [addr.flag, addr.landmark || addr.city || addr.country].filter(Boolean).join(' ') : item.data.filename);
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
      item.aiCircle = L.circle([activeCand.lat, activeCand.lon], {
        radius: Math.max(25, (activeCand.radiusKm || radiusKm || 25) * 1000),
        color: verified ? '#34d399' : '#a78bfa',
        fillColor: verified ? '#34d399' : '#a78bfa',
        fillOpacity: 0.14,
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
  if (radiusKm <= 200) return 8;
  return 5;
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
        No photos loaded yet. Upload photos or videos (with or without GPS metadata) or click <strong>Try 4 International Samples</strong>.
      </li>`;
    return;
  }

  for (const item of state.items) {
    const d = item.data;
    const coords = getItemPrimaryCoords(item);
    const li = document.createElement('li');
    li.className = `photo-card${item.id === state.selectedId ? ' selected' : ''}`;

    const previewSrc = item.previewUrl || d.thumbnailDataUrl;
    const addr = d.address;
    const topCand = d.vision?.candidates?.[0];
    let badgeHtml = `<span class="badge badge-warn">No GPS</span><span>${escapeHtml(d.camera?.model || formatBytes(d.sizeBytes))}</span>`;

    if (d.hasLocation) {
      const shortPlace = addr ? [addr.city || addr.landmark || addr.region, addr.country].filter(Boolean).join(', ') : '';
      badgeHtml = `<span class="badge badge-ok">${escapeHtml(addr?.flag || '📍')} ${d.locationSource === 'both' ? 'EXIF+AI' : 'Located'}</span><span>${escapeHtml(shortPlace || `${d.coordinates.lat.toFixed(3)}, ${d.coordinates.lon.toFixed(3)}`)}</span>`;
    } else if (coords?.isAi && topCand) {
      const verified = topCand.grounding?.verified;
      badgeHtml = `<span class="badge ${verified ? 'badge-grounded' : 'badge-ai'}">${escapeHtml(topCand.flag || '✨')} ${verified ? '✓ Verified' : 'AI Est.'}</span><span>${escapeHtml(topCand.streetAddress || topCand.placeName || topCand.country || '')}</span>`;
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

function renderInspector() {
  const item = state.items.find((i) => i.id === state.selectedId);
  if (!item) {
    inspector.classList.add('hidden');
    inspectorContent.innerHTML = '';
    return;
  }

  const d = item.data;
  const previewSrc = item.previewUrl || d.thumbnailDataUrl;
  const addr = d.address;
  const cam = d.camera || {};
  const ts = d.timestamp || {};
  const astro = d.astronomy;
  const lv = d.localVisual;
  const vision = d.vision;
  const activeCand = vision?.candidates?.[item.activeCandidateIdx || 0];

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
      sourcePills += `<span class="badge badge-ai">AI Estimate (±${activeCand.radiusKm} km)</span>`;
    }
  }
  if (vision?.pipeline) {
    sourcePills += `<span class="badge badge-ai">${vision.pipeline.passes}-Pass • ${vision.pipeline.framesAnalyzed} Frame${vision.pipeline.framesAnalyzed === 1 ? '' : 's'}</span>`;
  }
  if (d.exifVsAiDistanceKm !== null && d.exifVsAiDistanceKm !== undefined) {
    sourcePills += `<span class="badge badge-ok">EXIF vs AI Δ ${d.exifVsAiDistanceKm} km</span>`;
  }

  let html = `
    <div class="inspector-preview">
      ${previewSrc ? `<img src="${escapeHtml(previewSrc)}" alt="${escapeHtml(d.filename)}" />` : ''}
      <div>
        <div class="inspector-title">${escapeHtml(d.filename)}</div>
        <div class="inspector-sub">${escapeHtml(formatBytes(d.sizeBytes))}${d.coordSource ? ` • ${escapeHtml(d.coordSource)}` : ''}</div>
        <div class="source-pill-row">${sourcePills}</div>
      </div>
    </div>
    ${item.framePreviews?.length ? `
      <div class="keyframe-strip" title="Extracted video keyframes analyzed together">
        ${item.framePreviews.map((u, idx) => `<img src="${escapeHtml(u)}" alt="Keyframe ${idx + 1}" />`).join('')}
      </div>
    ` : ''}

    <button id="deep-visual-scan-btn" class="btn btn-ai btn-sm">
      ${getActiveVisionConfig()
        ? `✨ Re-Run Forensic Scan (${escapeHtml(getActiveVisionConfig().label)} • ${state.visionSettings.depth === 'fast' ? '1-Pass' : '2-Pass + Grounding'})`
        : '✨ Enable AI Forensic Visual Scan (Sun, Bricks, Sockets, Signs, OSM Grounding)'}
    </button>
  `;

  if (d.visionError) {
    html += `<div class="diagnostic-box">AI Visual Scan error: ${escapeHtml(d.visionError)}</div>`;
  }

  const displayCoords = d.coordinates || activeCand?.coordinates || null;
  if (displayCoords) {
    const decStr = `${displayCoords.lat.toFixed(6)}, ${displayCoords.lon.toFixed(6)}`;
    html += `
      <div class="detail-card">
        <h3>Address (${escapeHtml(activeCand?.grounding?.verified ? activeCand.grounding.source : (addr?.provider || (d.hasLocation ? 'EXIF GPS' : 'AI Visual Estimate')))})</h3>
        <div class="formatted-address">${escapeHtml(addr?.flag ? `${addr.flag} ` : '')}${escapeHtml(addr?.displayName || decStr)}</div>
        ${addr?.nativeName ? `<div class="native-name">Local name: ${escapeHtml(addr.nativeName)}</div>` : ''}
        ${activeCand?.grounding?.verified ? `
          <div class="grounding-callout">
            <strong>✓ Ground-Truth Pinpointed:</strong> ${escapeHtml(activeCand.grounding.matchedAddress)}
            ${activeCand.grounding.snappedDistanceKm > 0 ? ` (refined ${activeCand.grounding.snappedDistanceKm < 1 ? `${Math.round(activeCand.grounding.snappedDistanceKm * 1000)} m` : `${activeCand.grounding.snappedDistanceKm} km`} to exact map node)` : ''}
          </div>
        ` : ''}
        <div class="kv-grid">
          ${makeKvRow('Landmark', addr?.landmark)}
          ${makeKvRow('Street', addr?.street || activeCand?.streetAddress)}
          ${makeKvRow('Area', addr?.neighborhood)}
          ${makeKvRow('City', addr?.city)}
          ${makeKvRow('Region', addr?.region)}
          ${makeKvRow('Postcode', addr?.postcode)}
          ${makeKvRow('Country', addr?.country ? `${addr.country}${addr.countryCode ? ` (${addr.countryCode})` : ''}` : null)}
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
          <a class="map-link" href="${escapeHtml(displayCoords.googleMapsUrl)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
          <a class="map-link" href="${escapeHtml(displayCoords.openStreetMapUrl)}" target="_blank" rel="noopener noreferrer">OpenStreetMap ↗</a>
          <a class="map-link" href="${escapeHtml(displayCoords.appleMapsUrl)}" target="_blank" rel="noopener noreferrer">Apple Maps ↗</a>
        </div>
      </div>
    `;
  } else {
    html += `<div class="diagnostic-box">${escapeHtml(d.diagnostic)}</div>`;
    if (d.metadataHints) {
      const h = d.metadataHints;
      html += `
        <div class="detail-card">
          <h3>Text Location Hints (IPTC / XMP)</h3>
          <div class="kv-grid">
            ${makeKvRow('Sublocation', h.sublocation)}
            ${makeKvRow('City', h.city)}
            ${makeKvRow('State', h.state)}
            ${makeKvRow('Country', h.country)}
          </div>
        </div>
      `;
    }
  }

  if (vision) {
    html += `
      <div class="detail-card">
        <h3>Forensic Visual Analysis <span>${escapeHtml(vision.model || vision.providerLabel || vision.provider)}</span></h3>
        ${vision.summary ? `<p class="ai-summary">${escapeHtml(vision.summary)}</p>` : ''}
        ${vision.candidates?.length ? `
          <div class="candidate-list">
            ${vision.candidates.map((c, idx) => `
              <div class="candidate-card${(item.activeCandidateIdx || 0) === idx ? ' active' : ''}" data-cand-idx="${idx}">
                <div class="candidate-top">
                  <span>#${idx + 1} ${escapeHtml(c.flag || '')} ${escapeHtml(c.placeName)}</span>
                  <span class="badge ${c.grounding?.verified ? 'badge-grounded' : 'badge-ai'}">
                    ${c.grounding?.verified ? '✓ Verified • ' : ''}${Math.round((c.confidence || 0) * 100)}% • ±${c.radiusKm < 1 ? `${Math.round(c.radiusKm * 1000)}m` : `${c.radiusKm}km`}
                  </span>
                </div>
                <div class="candidate-sub">${escapeHtml([c.streetAddress, c.city, c.region, c.country].filter(Boolean).join(', '))}</div>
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
          ${vision.sunAndAstronomy ? renderEvidenceCard('☀️🌙 Sun & Moon Clues', [
            ['Sun Direction', vision.sunAndAstronomy.sunDirection],
            ['Shadows', vision.sunAndAstronomy.shadowAnalysis],
            ['Moon', vision.sunAndAstronomy.moonObservation],
            ['Time/Light', vision.sunAndAstronomy.lightingTimeOfDay],
            ['Hemisphere', vision.sunAndAstronomy.hemisphereHint]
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
          ${vision.infrastructure ? renderEvidenceCard('🛣️ Roads & Infrastructure', [
            ['Driving Side', vision.infrastructure.drivingSide],
            ['Road Markings', vision.infrastructure.roadMarkings],
            ['License Plates', vision.infrastructure.licensePlates],
            ['Poles/Bollards', vision.infrastructure.polesAndBollards],
            ['Street Furniture', vision.infrastructure.streetFurniture]
          ]) : ''}
          ${vision.languageAndText ? renderEvidenceCard('🔤 Exact OCR, Language & Brands', [
            ['Scripts', vision.languageAndText.scripts],
            ['Languages', vision.languageAndText.languages],
            ['Text Seen', vision.languageAndText.detectedText],
            ['Brands/Domains', vision.languageAndText.brandsOrDomains]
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
        <h3>Local Pixel Signals <span>offline</span></h3>
        <div class="kv-grid">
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

  if (d.altitude || d.direction || d.accuracy) {
    html += `
      <div class="detail-card">
        <h3>GPS Telemetry</h3>
        <div class="kv-grid">
          ${d.altitude ? makeKvRow('Altitude', `${d.altitude.meters} m (${d.altitude.feet} ft)${d.altitude.belowSeaLevel ? ' below sea level' : ''}`) : ''}
          ${d.direction ? makeKvRow('Direction', `${d.direction.degrees}° ${d.direction.cardinal} (${d.direction.ref})`) : ''}
          ${d.accuracy ? makeKvRow('Accuracy', `${d.accuracy.meters} (${d.accuracy.type})`) : ''}
        </div>
      </div>
    `;
  }

  if (cameraLine || exposureLine || ts.takenAt || cam.software || cam.width) {
    html += `
      <div class="detail-card">
        <h3>Camera &amp; Capture</h3>
        <div class="kv-grid">
          ${makeKvRow('Camera', cameraLine)}
          ${makeKvRow('Lens', cam.lens)}
          ${makeKvRow('Settings', exposureLine)}
          ${makeKvRow('Taken At', ts.takenAt ? `${ts.takenAt}${ts.offset ? ` (${ts.offset})` : ''}` : null)}
          ${makeKvRow('Dimensions', cam.width && cam.height ? `${cam.width} × ${cam.height}` : null)}
          ${makeKvRow('Software', cam.software)}
        </div>
      </div>
    `;
  }

  inspectorContent.innerHTML = html;
  inspector.classList.remove('hidden');

  const deepBtn = document.getElementById('deep-visual-scan-btn');
  if (deepBtn) {
    deepBtn.addEventListener('click', () => runDeepVisualScan(item));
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

async function runDeepVisualScan(item) {
  if (!getActiveVisionConfig()) {
    openVisionModal();
    return;
  }
  const btn = document.getElementById('deep-visual-scan-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Running 2-pass forensic scan + OSM ground-truth lookup...';
  }
  showStatus(`Running multi-crop forensic scan & ground-truth pinpointing on ${item.data.filename}...`);

  try {
    const form = new FormData();
    const uploadBlob = item.resizedBlob || item.file;
    if (!uploadBlob) throw new Error('Source image data is no longer available.');
    form.append('photo', uploadBlob, item.data.filename);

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

    const top = payload.vision?.candidates?.[0];
    if (top && typeof top.lat === 'number' && typeof top.lon === 'number') {
      map.setView([top.lat, top.lon], zoomForRadiusKm(top.radiusKm, top.grounding?.verified), { animate: true });
      const verifiedTag = top.grounding?.verified ? ' [✓ OSM Ground-Truth Verified]' : '';
      showStatus(`Forensic match: ${top.flag || ''} ${top.placeName} (${Math.round(top.confidence * 100)}% confidence)${verifiedTag}`, 'success');
    } else {
      showStatus('Forensic clues extracted, though no specific coordinates met confidence threshold.');
    }
  } catch (err) {
    item.data.visionError = err.message;
    renderInspector();
    showStatus(`Forensic Visual Scan failed: ${err.message}`, 'error');
  }
}

function selectItem(id, panToMap = true) {
  state.selectedId = id;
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
      map.setView([coords.lat, coords.lon], Math.max(map.getZoom(), targetZoom), { animate: true });
      item.marker?.openPopup();
    }
  }
}

function cleanupItemPreviews(item) {
  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  if (Array.isArray(item.framePreviews)) {
    item.framePreviews.forEach((u) => URL.revokeObjectURL(u));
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

  showStatus(`Preparing ${fileList.length} item${fileList.length === 1 ? '' : 's'} (extracting detail crops / keyframes, EXIF & 2-pass forensic AI)...`);

  const formData = new FormData();
  const staged = [];
  const localVisuals = [];

  for (let idx = 0; idx < fileList.length; idx++) {
    const file = fileList[idx];
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);

    if (isVideo) {
      try {
        const vf = await extractVideoKeyframes(file);
        formData.append('photos', vf.primaryBlob, `${file.name}-frame1.jpg`);
        vf.extraBlobs.forEach((b, k) => formData.append(`extraFrames_${idx}`, b, `${file.name}-frame${k + 2}.jpg`));
        localVisuals.push(vf.localVisual);
        staged.push({
          file,
          previewUrl: vf.framePreviews[0] || null,
          framePreviews: vf.framePreviews,
          resizedBlob: vf.primaryBlob,
          extraBlobs: vf.extraBlobs
        });
      } catch (err) {
        showStatus(`Could not decode video "${file.name}": ${err.message}`, 'error');
        return;
      }
    } else {
      formData.append('photos', file, file.name);
      const previewUrl = file.type.startsWith('image/') && !/heic|heif|tiff/i.test(file.type)
        ? URL.createObjectURL(file)
        : null;
      const { localVisual, resizedBlob, extraBlobs } = await analyzeImagePixelsLocally(file);
      extraBlobs.forEach((b, k) => formData.append(`extraFrames_${idx}`, b, `crop-${k + 1}.jpg`));
      localVisuals.push(localVisual);
      staged.push({
        file,
        previewUrl,
        framePreviews: null,
        resizedBlob,
        extraBlobs
      });
    }
  }

  formData.append('localVisualMeta', JSON.stringify(localVisuals));
  formData.append('visualScan', state.visionSettings.alwaysScan ? 'always' : 'auto');
  formData.append('analysisDepth', state.visionSettings.depth || 'deep');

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
      const s = staged[idx];
      state.items.push({
        id,
        data,
        file: s.file,
        previewUrl: s.previewUrl,
        framePreviews: s.framePreviews,
        resizedBlob: s.resizedBlob,
        extraBlobs: s.extraBlobs,
        marker: null,
        bearingLine: null,
        sunLine: null,
        shadowLine: null,
        aiCircle: null,
        pinNumber: null,
        activeCandidateIdx: 0
      });
    });

    state.selectedId = firstNewId ?? state.selectedId;
    refreshPinMarkers();
    renderList();
    renderInspector();
    updateControls();
    fitAllPins();

    showStatus(`Done: ${payload.locatedCount} of ${payload.count} item${payload.count === 1 ? '' : 's'} located.`, 'success');
  } catch (err) {
    staged.forEach(cleanupItemPreviews);
    showStatus(`Error: ${err.message}`, 'error');
  }
}

async function loadSamples() {
  loadSamplesBtn.disabled = true;
  showStatus('Loading 4 international EXIF sample photos...');
  try {
    const res = await fetch('/api/samples', { headers: buildAccessHeaders() });
    const data = await res.json();
    if (!data.samples || data.samples.length === 0) throw new Error('No sample files found on server.');

    const files = [];
    for (const sample of data.samples) {
      const imgRes = await fetch(sample.url);
      if (!imgRes.ok) continue;
      const blob = await imgRes.blob();
      files.push(new File([blob], sample.filename, { type: 'image/jpeg' }));
    }

    await uploadFiles(files);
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
  map.setView([lat, lon], 16, { animate: true });
  clearSearchBtn.classList.remove('hidden');
}

async function handleSearch(e) {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (!q) return;

  showStatus(`Looking up "${q}"...`);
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

// Offline OSINT Clue Deduction Workbench
async function loadClueCatalog() {
  try {
    const res = await fetch('/api/clues/catalog', { headers: buildAccessHeaders() });
    const data = await res.json();
    clueCategories.innerHTML = '';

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
          <span>${m.confidence}%</span>
        </div>
        <div class="match-bar"><div class="match-bar-fill" style="width:${m.confidence}%;"></div></div>
        <div class="match-sub">${m.matchedClues.length} matched clue${m.matchedClues.length === 1 ? '' : 's'}</div>
        ${m.contradictingClues.length ? `<div class="match-contra">⚠ ${escapeHtml(m.contradictingClues[0])}</div>` : ''}
      `;
      li.addEventListener('click', () => {
        map.setView([m.lat, m.lon], 5, { animate: true });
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
          .bindPopup(`<div class="popup-box"><div class="popup-title">${escapeHtml(m.flag)} ${escapeHtml(m.country)} (${m.confidence}%)</div><div>${escapeHtml(m.matchedClues.slice(0, 3).join(' • '))}</div></div>`)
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

// Sun & Shadow Chronolocation Solver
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
      solverStatus.textContent = 'No daylight regions match that sun/shadow angle at this UTC time. Try widening tolerance or checking the date.';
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
        .bindPopup(`<div class="popup-box"><div class="popup-title">Solar Match (${m.lat}°, ${m.lon}°)</div><div>Sun: ${m.solarAltitudeDeg}° elev, ${m.solarAzimuthDeg}° az</div><div>Shadow points: ${m.shadowBearingDeg}°</div><div>Error: ±${m.errorDeg}°</div></div>`)
        .addTo(state.solverLayer);
    });

    const bounds = L.latLngBounds(matches.map((m) => [m.lat, m.lon]));
    map.fitBounds(bounds.pad(0.2), { maxZoom: 5 });

    solverStatus.textContent = `Plotted ${matches.length} matching corridor points (sun target ${data.targetSunAzimuth}° az${data.targetSunElevation !== null ? `, ${data.targetSunElevation}° elev` : ''}).`;
    solverStatus.classList.remove('hidden');
    updateLegendVisibility();
  } catch (err) {
    solverStatus.textContent = `Solver error: ${err.message}`;
    solverStatus.classList.remove('hidden');
  }
}

// Vision Settings Modal Logic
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

    // Hide local Ollama option on public cloud hosts when disabled by server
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
  visionTestStatus.className = 'status-banner';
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
    'filename', 'hasLocation', 'locationSource', 'grounded', 'coordSource', 'latitude', 'longitude', 'dms',
    'altitude_m', 'direction_deg', 'solar_elev_deg', 'solar_az_deg', 'moon_phase',
    'displayName', 'city', 'region', 'postcode', 'country', 'countryCode',
    'ai_top_place', 'ai_confidence', 'exif_vs_ai_km', 'cameraMake', 'cameraModel', 'takenAt', 'diagnostic'
  ];
  const rows = state.items.map(({ data: d }) => {
    const topAi = d.vision?.candidates?.[0];
    return [
      d.filename,
      d.hasLocation,
      d.locationSource || '',
      topAi?.grounding?.verified ? 'yes' : 'no',
      d.coordSource || '',
      d.coordinates?.lat ?? topAi?.lat ?? '',
      d.coordinates?.lon ?? topAi?.lon ?? '',
      d.coordinates?.dms || topAi?.coordinates?.dms || '',
      d.altitude?.meters ?? '',
      d.direction?.degrees ?? '',
      d.astronomy?.solar?.altitudeDeg ?? '',
      d.astronomy?.solar?.azimuthDeg ?? '',
      d.astronomy?.lunar?.phaseName ?? '',
      d.address?.displayName || '',
      d.address?.city || '',
      d.address?.region || '',
      d.address?.postcode || '',
      d.address?.country || '',
      d.address?.countryCode || '',
      topAi?.placeName || '',
      topAi?.confidence ?? '',
      d.exifVsAiDistanceKm ?? '',
      d.camera?.make || '',
      d.camera?.model || '',
      d.timestamp?.takenAt || '',
      d.diagnostic || ''
    ].map(csvCell).join(',');
  });

  downloadBlob([headers.join(','), ...rows].join('\r\n'), 'photo-locations.csv', 'text/csv;charset=utf-8');
}

// Event bindings
tabPhotos.addEventListener('click', () => {
  tabPhotos.classList.add('active');
  tabPhotos.setAttribute('aria-selected', 'true');
  tabClues.classList.remove('active');
  tabClues.setAttribute('aria-selected', 'false');
  panelPhotos.classList.remove('hidden');
  panelClues.classList.add('hidden');
});

tabClues.addEventListener('click', () => {
  tabClues.classList.add('active');
  tabClues.setAttribute('aria-selected', 'true');
  tabPhotos.classList.remove('active');
  tabPhotos.setAttribute('aria-selected', 'false');
  panelClues.classList.remove('hidden');
  panelPhotos.classList.add('hidden');
});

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
  showStatus(getActiveVisionConfig() ? `AI Vision configured: ${getActiveVisionConfig().label}` : 'Settings saved.');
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
loadClueCatalog();
