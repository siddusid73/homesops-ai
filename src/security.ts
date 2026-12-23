import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { ServerResponse } from 'node:http';

// In production, load MASTER_KEY from AWS KMS / GCP Secret Manager / Vault (32-byte hex).
// In local dev without env var, generate a strong runtime key (or read DEV_ENCRYPTION_KEY).
const RAW_KEY_HEX = process.env.DATA_ENCRYPTION_KEY ?? '';
const MASTER_KEY: Buffer =
  RAW_KEY_HEX.length === 64
    ? Buffer.from(RAW_KEY_HEX, 'hex')
    : scryptSync(RAW_KEY_HEX || 'homeops-local-dev-key-change-in-prod', 'homeops-gcm-salt-v1', 32);

export function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(plain, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function generateSecureOtp(): string {
  return String(randomInt(1000, 10000));
}

export function encryptSensitive(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(payload: string): string {
  const [ivHex, tagHex, encHex] = payload.split(':');
  if (!ivHex || !tagHex || !encHex) return '';
  const decipher = createDecipheriv('aes-256-gcm', MASTER_KEY, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return dec.toString('utf8');
}

export function maskAccountNumber(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, '');
  if (digits.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskUpiId(upi: string): string {
  const parts = upi.split('@');
  if (parts.length !== 2) return '***@upi';
  const name = parts[0]!;
  const visible = name.length <= 2 ? name[0] ?? '*' : name.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(3, name.length - 2))}@${parts[1]}`;
}

export function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), payment=(), usb=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://nominatim.openstreetmap.org https://generativelanguage.googleapis.com https://api.openai.com; frame-ancestors 'none'; base-uri 'self';",
  );
}

// Per-IP sliding-window rate limiter (production equivalent: Redis / API Gateway WAF)
interface RateBucket {
  count: number;
  resetAt: number;
}
const buckets = new Map<string, RateBucket>();

export function checkRateLimit(
  ip: string,
  limit = 120,
  windowMs = 60_000,
): { allowed: boolean; remaining: number; resetInSec: number } {
  const now = Date.now();
  const bucket = buckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetInSec: Math.ceil(windowMs / 1000) };
  }
  bucket.count += 1;
  // Opportunistic cleanup so memory stays bounded under high traffic
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (now >= v.resetAt) buckets.delete(k);
    }
  }
  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    resetInSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}
