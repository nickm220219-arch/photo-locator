const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SYNODIC_MONTH = 29.530588853;
const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);
const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

function round(val, decimals = 1) {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

function normalizeAngle(deg) {
  return ((deg % 360) + 360) % 360;
}

function angularDiff(a, b) {
  const d = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return d > 180 ? 360 - d : d;
}

export function bearingToCardinal(deg) {
  const n = normalizeAngle(deg);
  return CARDINALS[Math.round(n / 22.5) % 16];
}

function parseDate(dateInput) {
  if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) {
    return dateInput;
  }
  if (typeof dateInput === 'string' || typeof dateInput === 'number') {
    const d = new Date(dateInput);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

function dayOfYearUTC(date) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const diff = date.getTime() - start;
  return Math.floor(diff / 86400000);
}

/**
 * NOAA-style solar position at UTC date/time and coordinates.
 * Azimuth convention: 0° = North, 90° = East, 180° = South, 270° = West.
 */
export function getSolarPosition(dateInput, lat, lon) {
  const date = parseDate(dateInput);
  const n = dayOfYearUTC(date);
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (n - 1 + (utcHours - 12) / 24);
  const eqtime = 229.18 * (
    0.000075
    + 0.001868 * Math.cos(gamma)
    - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma)
    - 0.040849 * Math.sin(2 * gamma)
  );
  const decl = 0.006918
    - 0.399912 * Math.cos(gamma)
    + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma)
    + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma)
    + 0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin = ((utcHours * 60 + eqtime + 4 * lon) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const hourAngleRad = hourAngleDeg * DEG2RAD;
  const latRad = lat * DEG2RAD;

  const cosZenith = Math.max(-1, Math.min(1,
    Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngleRad)
  ));
  const zenithDeg = Math.acos(cosZenith) * RAD2DEG;
  const altitudeDeg = 90 - zenithDeg;

  // ENU sun vector -> clockwise azimuth from North
  const east = -Math.cos(decl) * Math.sin(hourAngleRad);
  const north = Math.sin(decl) * Math.cos(latRad) - Math.cos(decl) * Math.sin(latRad) * Math.cos(hourAngleRad);
  const azimuthDeg = normalizeAngle(Math.atan2(east, north) * RAD2DEG);
  const shadowBearingDeg = normalizeAngle(azimuthDeg + 180);

  let daylightPhase;
  if (altitudeDeg < -18) daylightPhase = 'Night';
  else if (altitudeDeg < -0.5) daylightPhase = 'Twilight';
  else if (altitudeDeg < 10) daylightPhase = 'Golden Hour';
  else daylightPhase = 'Daylight';

  const shadowToHeightRatio = altitudeDeg > 0.5
    ? round(1 / Math.tan(altitudeDeg * DEG2RAD), 2)
    : null;

  let hemisphereNote;
  if (altitudeDeg <= 0) {
    hemisphereNote = 'Sun is below the horizon at this time.';
  } else if (Math.abs(lat) < 23.44) {
    hemisphereNote = 'Tropical zone — sun can pass either North or South depending on season.';
  } else if (lat > 0) {
    hemisphereNote = 'Northern Hemisphere (above Tropic of Cancer) — midday sun stays in the southern sky and shadows point North.';
  } else {
    hemisphereNote = 'Southern Hemisphere (below Tropic of Capricorn) — midday sun stays in the northern sky and shadows point South.';
  }

  return {
    dateIso: date.toISOString(),
    altitudeDeg: round(altitudeDeg, 1),
    azimuthDeg: round(azimuthDeg, 1),
    azimuthCardinal: bearingToCardinal(azimuthDeg),
    shadowBearingDeg: round(shadowBearingDeg, 1),
    shadowCardinal: bearingToCardinal(shadowBearingDeg),
    shadowToHeightRatio,
    declinationDeg: round(decl * RAD2DEG, 2),
    daylightPhase,
    isDaylight: altitudeDeg > 0,
    hemisphereNote
  };
}

/**
 * Computes lunar phase, illumination, and hemisphere orientation cue.
 */
export function getLunarPosition(dateInput, lat = null) {
  const date = parseDate(dateInput);
  const daysSinceRef = (date.getTime() - REF_NEW_MOON_MS) / 86400000;
  const ageDays = ((daysSinceRef % SYNODIC_MONTH) + SYNODIC_MONTH) % SYNODIC_MONTH;
  const phaseFraction = ageDays / SYNODIC_MONTH;
  const illuminationPct = round(((1 - Math.cos(2 * Math.PI * phaseFraction)) / 2) * 100, 1);

  let phaseName;
  if (phaseFraction < 0.03 || phaseFraction > 0.97) phaseName = 'New Moon';
  else if (phaseFraction < 0.22) phaseName = 'Waxing Crescent';
  else if (phaseFraction < 0.28) phaseName = 'First Quarter';
  else if (phaseFraction < 0.47) phaseName = 'Waxing Gibbous';
  else if (phaseFraction < 0.53) phaseName = 'Full Moon';
  else if (phaseFraction < 0.72) phaseName = 'Waning Gibbous';
  else if (phaseFraction < 0.78) phaseName = 'Last Quarter';
  else phaseName = 'Waning Crescent';

  let hemisphereOrientation = 'Lit side points right when waxing in the Northern Hemisphere, left in the Southern Hemisphere, and horizontally near the Equator.';
  if (typeof lat === 'number' && Number.isFinite(lat)) {
    if (lat > 15) {
      hemisphereOrientation = phaseFraction < 0.5
        ? 'Northern Hemisphere: waxing Moon appears lit on the RIGHT side (like a "D").'
        : 'Northern Hemisphere: waning Moon appears lit on the LEFT side (like a "C").';
    } else if (lat < -15) {
      hemisphereOrientation = phaseFraction < 0.5
        ? 'Southern Hemisphere: waxing Moon appears lit on the LEFT side (inverted "D" / "C").'
        : 'Southern Hemisphere: waning Moon appears lit on the RIGHT side (inverted "C" / "D").';
    } else {
      hemisphereOrientation = 'Equatorial zone: crescent Moon appears tilted horizontally like a boat ("U" or "∩").';
    }
  }

  return {
    dateIso: date.toISOString(),
    ageDays: round(ageDays, 1),
    phaseFraction: round(phaseFraction, 3),
    phaseName,
    illuminationPct,
    hemisphereOrientation
  };
}

/**
 * Sweeps a global lat/lon grid to find regions matching an observed sun/shadow direction
 * and/or solar elevation at a given UTC timestamp.
 */
export function solveSolarCorridor({
  date,
  observedSunAzimuth = null,
  observedShadowBearing = null,
  observedSunElevation = null,
  toleranceDeg = 12
} = {}) {
  const parsedDate = parseDate(date);
  let targetSunAzimuth = null;

  if (typeof observedSunAzimuth === 'number' && Number.isFinite(observedSunAzimuth)) {
    targetSunAzimuth = normalizeAngle(observedSunAzimuth);
  } else if (typeof observedShadowBearing === 'number' && Number.isFinite(observedShadowBearing)) {
    targetSunAzimuth = normalizeAngle(observedShadowBearing + 180);
  }

  const targetElev = typeof observedSunElevation === 'number' && Number.isFinite(observedSunElevation)
    ? observedSunElevation
    : null;

  const tol = Math.max(2, Math.min(45, Number(toleranceDeg) || 12));

  if (targetSunAzimuth === null && targetElev === null) {
    return {
      dateIso: parsedDate.toISOString(),
      targetSunAzimuth: null,
      targetSunElevation: null,
      toleranceDeg: tol,
      matches: []
    };
  }

  const matches = [];
  for (let lat = -65; lat <= 75; lat += 5) {
    for (let lon = -180; lon <= 175; lon += 5) {
      const solar = getSolarPosition(parsedDate, lat, lon);
      if (solar.altitudeDeg <= 0.5) continue;

      let azError = 0;
      if (targetSunAzimuth !== null) {
        azError = angularDiff(solar.azimuthDeg, targetSunAzimuth);
        if (azError > tol) continue;
      }

      let elevError = 0;
      if (targetElev !== null) {
        elevError = Math.abs(solar.altitudeDeg - targetElev);
        if (elevError > tol) continue;
      }

      const errorDeg = round(
        targetSunAzimuth !== null && targetElev !== null
          ? Math.hypot(azError, elevError)
          : (targetSunAzimuth !== null ? azError : elevError),
        1
      );

      matches.push({
        lat,
        lon,
        errorDeg,
        solarAltitudeDeg: solar.altitudeDeg,
        solarAzimuthDeg: solar.azimuthDeg,
        shadowBearingDeg: solar.shadowBearingDeg
      });
    }
  }

  matches.sort((a, b) => a.errorDeg - b.errorDeg);
  return {
    dateIso: parsedDate.toISOString(),
    targetSunAzimuth: targetSunAzimuth !== null ? round(targetSunAzimuth, 1) : null,
    targetSunElevation: targetElev !== null ? round(targetElev, 1) : null,
    toleranceDeg: tol,
    totalMatches: matches.length,
    matches: matches.slice(0, 120)
  };
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return round(R * c, 1);
}
