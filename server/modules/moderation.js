/**
 * Reusable Moderation, Anti-Scam, Anti-Sale, Sanitization & Audit Module
 */
import { sha256 } from './crypto.js';

/**
 * Strict XSS / control-character sanitization for user-entered plain text.
 */
export function sanitizeText(value, maxLen = 2000) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Anti-sale, commercial breeder, and illegal pet-trade pattern detector (EN + TA + Tanglish).
 */
const SALE_RULES = [
  { id: 'explicit_sale', weight: 5, re: /\b(for\s*sale|sell|selling|buy\s*now|price\s*is|fixed\s*price|negotiable|rate\s*:?\s*(rs|₹|\d)|discount|offer\s*price)\b/i },
  { id: 'breeder_commercial', weight: 5, re: /\b(breeder|stud\s*service|mating\s*service|kennel\s*club\s*papers|kci\s*papers|pure\s*line|show\s*quality|champion\s*line|litter\s*available|wholesale|pet\s*shop|import\s*quality)\b/i },
  { id: 'currency_price', weight: 4, re: /(?:₹|rs\.?|inr)\s*[1-9]\d{2,5}\b|\b[1-9]\d{3,5}\s*(?:₹|rs\.?|rupees)\b/i },
  { id: 'tamil_sale', weight: 5, re: /(விற்பனை|விலை|விற்கப்படும்|விற்க|வாங்க|பிரீடர்|செல்லப்பிராணி\s*கடை|குட்டி\s*விற்பனை)/i },
  { id: 'tanglish_sale', weight: 5, re: /\b(virpanai|vilai|vikkiren|vaanga|rate\s*evalo|kutti\s*sale)\b/i },
];

// Exceptions where a verified rescuer transparently notes a sterilisation/rehoming cost.
const ALLOWED_COST_NOTE_RE = /\b(sterilis|steriliz|neuter|spay|vaccin|vet\s*receipt|rehoming\s*cost|medical\s*bill|no\s*sale|not\s*for\s*sale|free\s*adoption)\b|கருத்தடை|தடுப்பூசி|விற்பனைக்கு\s*அல்ல/i;

export function detectSaleContent(text = '', { isVerifiedRescuer = false, isCostNote = false } = {}) {
  const input = String(text || '');
  const matches = [];
  let score = 0;
  for (const rule of SALE_RULES) {
    if (rule.re.test(input)) {
      matches.push(rule.id);
      score += rule.weight;
    }
  }
  // Allow plain sterilisation/vaccination cost note ONLY in the dedicated field for verified rescuers
  if (isCostNote && isVerifiedRescuer && ALLOWED_COST_NOTE_RE.test(input) && !matches.includes('breeder_commercial') && !matches.includes('explicit_sale')) {
    return { blocked: false, score: 0, flags: [], note: 'allowed_rescuer_medical_note' };
  }
  if (isVerifiedRescuer && matches.length === 1 && matches[0] === 'currency_price' && ALLOWED_COST_NOTE_RE.test(input)) {
    return { blocked: false, score: 1, flags: ['medical_cost_note_checked'] };
  }
  return {
    blocked: score >= 5,
    flagged: score >= 4,
    score,
    flags: matches,
  };
}

/**
 * Scam pattern detector for relay messages and post notes (EN + TA + Tanglish).
 */
const SCAM_RULES = [
  { id: 'payment_request', weight: 4, re: /\b(pay|payment|send\s*money|transfer|advance|deposit|booking\s*fee|ransom|reward\s*first|token\s*amount|refund)\b/i },
  { id: 'upi_or_wallet', weight: 5, re: /\b(upi|gpay|google\s*pay|phonepe|paytm|bhim|bank\s*account|ifsc|qr\s*code|scan\s*(to|and)\s*pay)\b|[a-zA-Z0-9._-]{2,}@(ybl|okaxis|okhdfcbank|okicici|oksbi|upi|paytm|ibl|axl)\b/i },
  { id: 'courier_or_shipping', weight: 5, re: /\b(courier|cargo|shipping|crate\s*fee|transport\s*fee|flight\s*ticket|delivery\s*charge|customs|clearance|vaccination\s*permit\s*fee)\b/i },
  { id: 'off_platform_link', weight: 4, re: /(https?:\/\/|www\.|bit\.ly|tinyurl|t\.me\/|wa\.me\/|chat\.whatsapp\.com|forms\.gle|shorturl)/i },
  { id: 'urgency_pressure', weight: 3, re: /\b(urgent(?:ly)?|right\s*now|immediately|within\s*\d+\s*(min|hour)|last\s*chance|or\s*i\s*will|give\s*away\s*today|leaving\s*country|moving\s*abroad|army\s*transfer|otp)\b/i },
  { id: 'impersonation', weight: 4, re: /\b(i\s*am\s*from\s*(police|awbi|blue\s*cross|municipality|board\s*admin|support)|verify\s*your\s*code|send\s*me\s*the\s*otp|share\s*verification\s*code)\b/i },
  { id: 'tamil_scam', weight: 4, re: /(பணம்|அனுப்பு|முன்பணம்|கூரியர்|லிங்க்|உடனடியாக|கட்டணம்|வங்கி|ஓடிபி|அவசரம்\s*பணம்)/i },
  { id: 'amount_mention', weight: 3, re: /(?:₹|rs\.?|inr)\s*\d{2,6}\b/i },
];

export function detectScamPatterns(text = '') {
  const input = String(text || '');
  const flags = [];
  let score = 0;
  for (const rule of SCAM_RULES) {
    if (rule.re.test(input)) {
      flags.push(rule.id);
      score += rule.weight;
    }
  }
  let severity = 'none';
  if (score >= 7 || flags.includes('upi_or_wallet') || flags.includes('courier_or_shipping') || flags.includes('impersonation')) {
    severity = 'high';
  } else if (score >= 4) {
    severity = 'medium';
  } else if (score >= 3) {
    severity = 'low';
  }
  return {
    flagged: severity === 'high' || severity === 'medium',
    severity,
    score,
    flags,
  };
}

/**
 * Compute Jaccard similarity of normalized word tokens for duplicate text detection.
 */
export function textSimilarity(a = '', b = '') {
  const tokenize = (s) => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const token of setA) {
    if (setB.has(token)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

/**
 * Simple in-memory sliding-window rate limiter keyed by IP/actor + bucket.
 */
const buckets = new Map();

export function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    buckets.set(key, list);
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  list.push(now);
  buckets.set(key, list);
  return { allowed: true, remaining: maxRequests - list.length, retryAfterSec: 0 };
}

export function resetRateLimits() {
  buckets.clear();
}

/**
 * Build a tamper-evident hash-chained audit entry.
 */
export function computeAuditHash(prevHash, entry) {
  const payload = JSON.stringify({
    prevHash: prevHash || 'GENESIS',
    action: entry.action,
    actorId: entry.actorId || 'system',
    actorRole: entry.actorRole || 'system',
    targetType: entry.targetType || '',
    targetId: entry.targetId || '',
    summary: entry.summary || '',
    createdAt: entry.createdAt,
  });
  return sha256(payload);
}

export function verifyAuditChain(rows = []) {
  let prevHash = 'GENESIS';
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const expected = computeAuditHash(prevHash, {
      action: row.action,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      targetType: row.target_type,
      targetId: row.target_id,
      summary: row.summary,
      createdAt: row.created_at,
    });
    if (row.prev_hash !== prevHash || row.entry_hash !== expected) {
      return { valid: false, brokenAtIndex: i, id: row.id };
    }
    prevHash = row.entry_hash;
  }
  return { valid: true, count: rows.length, headHash: prevHash };
}
