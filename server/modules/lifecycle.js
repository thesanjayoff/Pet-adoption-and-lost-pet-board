/**
 * Post lifecycle, expiry, renewal, one-tap close, and photo privacy hiding.
 */
import { POLICY } from '../config.js';
import { randomToken } from './crypto.js';
import { appendAudit } from '../db.js';

export const VALID_TYPES = ['lost', 'found', 'adoptable', 'sighting', 'community'];
export const VALID_STATUSES = ['open', 'matched', 'reunited', 'adopted', 'closed', 'expired'];
export const CLOSED_STATUSES = new Set(['reunited', 'adopted', 'closed', 'expired']);

export const ALLOWED_TRANSITIONS = {
  open: ['matched', 'reunited', 'adopted', 'closed', 'expired'],
  matched: ['open', 'reunited', 'adopted', 'closed', 'expired'],
  expired: ['open', 'closed'], // renewing re-opens
  reunited: ['open'],
  adopted: ['open'],
  closed: ['open'],
};

export function computeExpiryDate(type, fromDate = new Date()) {
  const days = POLICY.POST_EXPIRY_DAYS[type] || 30;
  return new Date(fromDate.getTime() + days * 86400 * 1000).toISOString();
}

export function addTimelineEvent(db, postId, { eventType, messageEn, messageTa = '', areaId = null, createdAt = null }) {
  const id = `tl_${randomToken(8)}`;
  const ts = createdAt || new Date().toISOString();
  db.prepare(
    `INSERT INTO post_timeline (id, post_id, event_type, message_en, message_ta, area_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, postId, eventType, messageEn, messageTa || messageEn, areaId, ts);
  return id;
}

export function canTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true;
  return Boolean(ALLOWED_TRANSITIONS[fromStatus]?.includes(toStatus));
}

/**
 * Mark overdue open/matched posts as expired and hide photos on resolved posts past grace period.
 */
export function runLifecycleSweep(db, nowDate = new Date()) {
  const nowIso = nowDate.toISOString();

  const expiring = db
    .prepare(`SELECT id, type, area_id FROM posts WHERE status IN ('open','matched') AND expires_at <= ?`)
    .all(nowIso);

  const expireStmt = db.prepare(`UPDATE posts SET status = 'expired', updated_at = ? WHERE id = ?`);
  for (const p of expiring) {
    expireStmt.run(nowIso, p.id);
    addTimelineEvent(db, p.id, {
      eventType: 'status_change',
      messageEn: 'Post expired automatically because it was not renewed. Poster can renew anytime.',
      messageTa: 'புதுப்பிக்கப்படாததால் இந்த பதிவு தானாக காலாவதியானது. பதிவிட்டவர் எப்போதும் புதுப்பிக்கலாம்.',
      areaId: p.area_id,
      createdAt: nowIso,
    });
  }

  // Hide photos after configurable period post-resolution (reunited / adopted / closed)
  const hideCutoff = new Date(nowDate.getTime() - POLICY.PHOTO_HIDE_AFTER_CLOSE_DAYS * 86400 * 1000).toISOString();
  const toHide = db
    .prepare(
      `SELECT id FROM posts
       WHERE status IN ('reunited','adopted','closed')
         AND closed_at IS NOT NULL
         AND closed_at <= ?
         AND photos_hidden_at IS NULL`
    )
    .all(hideCutoff);

  const hideStmt = db.prepare(`UPDATE posts SET photos_hidden_at = ?, updated_at = ? WHERE id = ?`);
  for (const p of toHide) {
    hideStmt.run(nowIso, nowIso, p.id);
  }

  if (expiring.length > 0 || toHide.length > 0) {
    appendAudit(db, {
      action: 'lifecycle.sweep',
      actorId: 'system',
      actorRole: 'system',
      summary: `Expired ${expiring.length} post(s), hid photos on ${toHide.length} closed post(s)`,
    });
  }

  return { expiredCount: expiring.length, photosHiddenCount: toHide.length };
}

export function renewPost(db, post, actorId = 'poster', actorRole = 'user') {
  const now = new Date();
  const nowIso = now.toISOString();
  const nextExpiry = new Date(now.getTime() + POLICY.RENEWAL_DAYS * 86400 * 1000).toISOString();
  const nextStatus = post.status === 'expired' ? 'open' : post.status;
  db.prepare(
    `UPDATE posts SET status = ?, last_confirmed_at = ?, expires_at = ?, updated_at = ? WHERE id = ?`
  ).run(nextStatus, nowIso, nextExpiry, nowIso, post.id);
  addTimelineEvent(db, post.id, {
    eventType: 'renewed',
    messageEn: 'Status confirmed active by poster and extended.',
    messageTa: 'பதிவிட்டவரால் நிலை உறுதிப்படுத்தப்பட்டு நீட்டிக்கப்பட்டது.',
    areaId: post.area_id,
    createdAt: nowIso,
  });
  appendAudit(db, {
    action: 'post.renewed',
    actorId,
    actorRole,
    targetType: 'post',
    targetId: post.id,
    summary: `Post renewed until ${nextExpiry.slice(0, 10)}`,
  });
  return db.prepare('SELECT * FROM posts WHERE id = ?').get(post.id);
}

export function closePost(db, post, outcomeStatus, outcomeNote = '', actorId = 'poster', actorRole = 'user') {
  if (!['reunited', 'adopted', 'closed'].includes(outcomeStatus)) {
    throw new Error('Invalid close outcome');
  }
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE posts
     SET status = ?, outcome_note = ?, closed_at = ?, last_confirmed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(outcomeStatus, outcomeNote.slice(0, 500), nowIso, nowIso, nowIso, post.id);

  const labelEn =
    outcomeStatus === 'reunited'
      ? 'Marked as reunited with family.'
      : outcomeStatus === 'adopted'
        ? 'Marked as adopted into a home.'
        : 'Post closed.';
  const labelTa =
    outcomeStatus === 'reunited'
      ? 'குடும்பத்துடன் மீண்டும் சேர்ந்ததாக குறிக்கப்பட்டது.'
      : outcomeStatus === 'adopted'
        ? 'தத்தெடுக்கப்பட்டதாக குறிக்கப்பட்டது.'
        : 'பதிவு மூடப்பட்டது.';

  addTimelineEvent(db, post.id, {
    eventType: 'closed',
    messageEn: outcomeNote ? `${labelEn} ${outcomeNote}` : labelEn,
    messageTa: labelTa,
    areaId: post.area_id,
    createdAt: nowIso,
  });
  appendAudit(db, {
    action: 'post.closed',
    actorId,
    actorRole,
    targetType: 'post',
    targetId: post.id,
    summary: `Post closed as ${outcomeStatus}`,
  });

  // Schedule optional 30/90 day follow-up reminders for adopted posts
  if (outcomeStatus === 'adopted') {
    const nowMs = Date.now();
    for (const days of POLICY.FOLLOWUP_DAYS) {
      db.prepare(
        `INSERT INTO followups (id, post_id, rescuer_id, due_day, due_at, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'scheduled', ?)`
      ).run(
        `fu_${randomToken(8)}`,
        post.id,
        post.rescuer_id || null,
        days,
        new Date(nowMs + days * 86400 * 1000).toISOString(),
        nowIso
      );
    }
  }

  return db.prepare('SELECT * FROM posts WHERE id = ?').get(post.id);
}
