/**
 * Cloud deployment security utilities:
 * - HTTP security headers
 * - Per-IP sliding/fixed-window rate limiting
 * - Optional shared access code protection (APP_ACCESS_CODE)
 * - Loopback & SSRF URL validation
 */

export function isLoopbackIp(ip = '') {
  const s = String(ip).trim();
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1';
}

export function validateOllamaBaseUrl(rawUrl, allowRemote = false) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid Ollama base URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama URL must use http:// or https://.');
  }

  const host = parsed.hostname.toLowerCase();
  // Always block cloud instance metadata endpoints (AWS/GCP/Azure/Alibaba)
  if (
    host === '169.254.169.254'
    || host === 'metadata.google.internal'
    || host === '100.100.100.200'
    || host.endsWith('.internal')
  ) {
    throw new Error('Blocked unsafe metadata host in base URL.');
  }

  if (!allowRemote && host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]') {
    throw new Error('Ollama base URL is restricted to localhost (127.0.0.1).');
  }

  return parsed.origin;
}

export function securityHeadersMiddleware(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
}

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 100,
  skipFn = null,
  message = 'Too many requests from this IP. Please try again shortly.'
} = {}) {
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) buckets.delete(key);
    }
  }, Math.min(windowMs, 60000));
  if (typeof cleanup.unref === 'function') cleanup.unref();

  return function rateLimitMiddleware(req, res, next) {
    if (typeof skipFn === 'function' && skipFn(req)) {
      return next();
    }

    const limit = typeof max === 'function' ? max() : max;
    if (!Number.isFinite(limit) || limit <= 0) return next();

    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, limit - entry.count);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        retryAfterSeconds
      });
    }

    return next();
  };
}

export function accessCodeMiddleware(req, res, next) {
  const expected = String(process.env.APP_ACCESS_CODE || '').trim();
  if (!expected) return next();

  // Allow healthcheck and vision config discovery without access code
  if (req.path === '/health' || req.path === '/config/vision') {
    return next();
  }

  const supplied = String(req.get('x-access-code') || req.query?.accessCode || '').trim();
  if (supplied && supplied === expected) {
    return next();
  }

  return res.status(401).json({
    error: 'This cloud server requires an access code. Click "AI Vision" in the top bar to enter the access code.',
    requiresAccessCode: true
  });
}
