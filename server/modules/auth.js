import crypto from 'node:crypto';
import { getSessionSecret, RUNTIME } from '../config.js';
import { hmacSha256, safeEqual, sha256, encryptField, randomToken } from './crypto.js';
import { appendAudit } from '../db.js';

export const SESSION_COOKIE = 'un_session';
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

export function normalizePhone(raw = '') {
  const digits = String(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return `+91${digits}`;
  return digits;
}

export function hashPhone(raw) {
  return sha256(`phone:${normalizePhone(raw)}`);
}

export function signSession(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256(getSessionSecret(), data);
  return `${data}.${sig}`;
}

export function verifySession(cookieVal) {
  if (!cookieVal || typeof cookieVal !== 'string') return null;
  const parts = cookieVal.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = hmacSha256(getSessionSecret(), data);
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requestOtp(db, rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (!/^\+?\d{10,14}$/.test(phone)) {
    throw new Error('Enter a valid phone number');
  }
  const phoneHash = hashPhone(phone);
  const code = String(crypto.randomInt(100000, 999999));
  const id = `otp_${randomToken(8)}`;
  const now = new Date();
  const expires = new Date(now.getTime() + OTP_TTL_MS);

  db.prepare(
    `INSERT INTO otp_challenges (id, phone_hash, otp_hash, attempts, expires_at, created_at)
     VALUES (?, ?, ?, 0, ?, ?)`
  ).run(id, phoneHash, sha256(`otp:${id}:${code}`), expires.toISOString(), now.toISOString());

  return {
    challengeId: id,
    expiresAt: expires.toISOString(),
    // Only included in non-production / explicit dev flag
    devCode: RUNTIME.DEV_SHOW_OTP ? code : undefined,
  };
}

export function verifyOtpAndLogin(db, challengeId, code, displayName = '') {
  const row = db.prepare('SELECT * FROM otp_challenges WHERE id = ?').get(challengeId);
  if (!row) return { ok: false, error: 'invalid_challenge' };
  if (row.used_at) return { ok: false, error: 'challenge_used' };
  if (Date.now() > new Date(row.expires_at).getTime()) return { ok: false, error: 'otp_expired' };
  if (row.attempts >= MAX_OTP_ATTEMPTS) return { ok: false, error: 'too_many_attempts' };

  const candidateHash = sha256(`otp:${challengeId}:${String(code).trim()}`);
  if (!safeEqual(row.otp_hash, candidateHash)) {
    db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(challengeId);
    return { ok: false, error: 'invalid_otp' };
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE otp_challenges SET used_at = ? WHERE id = ?').run(now, challengeId);

  let user = db.prepare('SELECT * FROM users WHERE phone_hash = ?').get(row.phone_hash);
  if (!user) {
    const userId = `usr_${randomToken(9)}`;
    const safeName = (displayName || '').replace(/<[^>]*>/g, '').trim().slice(0, 60) || 'Community Member';
    db.prepare(
      `INSERT INTO users (id, phone_hash, display_name, role, lang, blocked, created_at, updated_at)
       VALUES (?, ?, ?, 'user', 'en', 0, ?, ?)`
    ).run(userId, row.phone_hash, safeName, now, now);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    appendAudit(db, {
      action: 'user.registered',
      actorId: userId,
      actorRole: 'user',
      targetType: 'user',
      targetId: userId,
      summary: 'New OTP user account created',
    });
  } else if (user.blocked) {
    return { ok: false, error: 'account_blocked' };
  }

  const token = signSession({
    uid: user.id,
    role: user.role,
    exp: Date.now() + 14 * 24 * 60 * 60 * 1000,
  });

  return {
    ok: true,
    token,
    user: publicUser(user),
  };
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.display_name,
    role: user.role,
    lang: user.lang,
    createdAt: user.created_at,
  };
}

export function encryptContact(contact) {
  return encryptField(contact);
}

export function makeAnonToken() {
  const token = randomToken(24);
  return {
    token,
    hash: sha256(`anon:${token}`),
  };
}

export function hashAnonToken(token) {
  if (!token) return '';
  return sha256(`anon:${String(token).trim()}`);
}

export function attachAuth(db) {
  return (req, _res, next) => {
    const cookieVal = req.cookies?.[SESSION_COOKIE];
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null;
    const session = verifySession(cookieVal || bearer);
    if (session?.uid) {
      const user = db.prepare('SELECT * FROM users WHERE id = ? AND blocked = 0').get(session.uid);
      if (user) req.user = user;
    }
    req.anonToken = req.headers['x-post-token'] || req.query.postToken || '';
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

export function isPostOwner(post, req) {
  if (req.user && post.owner_user_id && req.user.id === post.owner_user_id) return true;
  if (req.user && (req.user.role === 'admin' || req.user.role === 'moderator')) return false; // moderator actions use explicit routes
  if (req.anonToken && post.anon_token_hash) {
    return safeEqual(hashAnonToken(req.anonToken), post.anon_token_hash);
  }
  return false;
}

export function canManagePost(post, req) {
  if (isPostOwner(post, req)) return true;
  if (req.user && (req.user.role === 'moderator' || req.user.role === 'admin')) return true;
  return false;
}
