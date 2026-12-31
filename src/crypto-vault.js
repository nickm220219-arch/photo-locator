import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const MAGIC_HEADER = Buffer.from('GFV1'); // GeoForensics Vault v1 binary envelope
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
export const OWNER_COOKIE_NAME = 'gf_owner_token';

/**
 * Loads or generates a persistent 256-bit master encryption key for the vault.
 * Prefers STORAGE_ENCRYPTION_KEY env var (hex or base64 or passphrase -> SHA-256),
 * falling back to a chmod-0600 key file inside dataDir so encryption is ALWAYS on.
 */
export async function loadOrCreateMasterKey(dataDir) {
  const envRaw = String(process.env.STORAGE_ENCRYPTION_KEY || '').trim();
  if (envRaw) {
    if (/^[0-9a-fA-F]{64}$/.test(envRaw)) {
      return Buffer.from(envRaw, 'hex');
    }
    return crypto.createHash('sha256').update(envRaw, 'utf8').digest();
  }

  const keyPath = path.join(dataDir, '.vault-master.key');
  try {
    const existing = (await fs.readFile(keyPath, 'utf8')).trim();
    if (/^[0-9a-fA-F]{64}$/.test(existing)) {
      return Buffer.from(existing, 'hex');
    }
  } catch {
    // Generate a fresh key on first boot
  }

  const fresh = crypto.randomBytes(KEY_BYTES);
  try {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(keyPath, fresh.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Graceful fallback if filesystem is read-only
  }
  return fresh;
}

/**
 * Derives a deterministic, non-reversible owner ID from a raw browser session token.
 * Raw tokens are NEVER written to disk.
 */
export function deriveOwnerId(masterKey, rawToken) {
  return crypto
    .createHmac('sha256', masterKey)
    .update(`owner-id:${String(rawToken)}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Derives a unique 256-bit AES-GCM data encryption key (DEK) for a specific owner
 * (or for the encrypted AI training store when scope === 'ai-training').
 */
export function deriveScopedKey(masterKey, scopeId) {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      masterKey,
      Buffer.from(`gf-salt:${scopeId}`, 'utf8'),
      Buffer.from('geoforensics-aes-256-gcm-v1', 'utf8'),
      KEY_BYTES
    )
  );
}

/**
 * Encrypts a Buffer with AES-256-GCM + optional AAD (ownerId:recordId).
 * Binary layout: [4B magic "GFV1"][12B IV][16B auth tag][ciphertext]
 */
export function encryptBuffer(plaintextBuf, key, aad = '') {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC_HEADER, iv, tag, encrypted]);
}

/**
 * Decrypts a GFV1 AES-256-GCM buffer. Throws if tampered or wrong key/AAD.
 */
export function decryptBuffer(payloadBuf, key, aad = '') {
  if (!Buffer.isBuffer(payloadBuf) || payloadBuf.length < MAGIC_HEADER.length + IV_BYTES + TAG_BYTES) {
    throw new Error('Invalid encrypted vault payload');
  }
  if (!payloadBuf.subarray(0, 4).equals(MAGIC_HEADER)) {
    throw new Error('Unrecognized vault envelope format');
  }
  const iv = payloadBuf.subarray(4, 4 + IV_BYTES);
  const tag = payloadBuf.subarray(4 + IV_BYTES, 4 + IV_BYTES + TAG_BYTES);
  const ciphertext = payloadBuf.subarray(4 + IV_BYTES + TAG_BYTES);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function encryptJson(obj, key, aad = '') {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  return encryptBuffer(buf, key, aad);
}

export function decryptJson(payloadBuf, key, aad = '') {
  const plain = decryptBuffer(payloadBuf, key, aad);
  return JSON.parse(plain.toString('utf8'));
}

/**
 * Parses Cookie header cleanly without extra dependencies.
 */
export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function generateOwnerToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function isValidOwnerToken(token) {
  return typeof token === 'string' && /^[a-zA-Z0-9_-]{24,128}$/.test(token);
}
