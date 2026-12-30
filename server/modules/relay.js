/**
 * Relay messaging & hidden-detail contact gate.
 * - Contact details and hidden identifying details are AES-256-GCM encrypted at rest.
 * - Contact details are NEVER exposed on public post endpoints or by guessing IDs.
 * - Contact details are ONLY decrypted and returned for a specific approved thread
 *   belonging to the requesting claimant (verified by user session or thread token).
 * - Anti-harvesting detection flags users querying many distinct posts in a short window.
 */
import { POLICY } from '../config.js';
import { encryptField, decryptField, randomToken, safeEqual, sha256 } from './crypto.js';
import { detectScamPatterns, sanitizeText } from './moderation.js';
import { appendAudit } from '../db.js';
import { addTimelineEvent } from './lifecycle.js';

const harvestTracker = new Map();

export function recordPostContactProbe(actorKey, postId) {
  const now = Date.now();
  const list = (harvestTracker.get(actorKey) || []).filter((entry) => now - entry.ts < 3600 * 1000);
  list.push({ postId, ts: now });
  harvestTracker.set(actorKey, list);
  const uniquePosts = new Set(list.map((e) => e.postId)).size;
  return {
    uniquePostsLastHour: uniquePosts,
    suspicious: uniquePosts >= POLICY.HARVEST_THRESHOLD_UNIQUE_POSTS_PER_HOUR,
  };
}

export function resetHarvestTracker() {
  harvestTracker.clear();
}

export function createRelayThread(db, { post, claimantUser = null, claimantLabel = '', hiddenDetailAnswer = '', messageBody = '', actorKey = 'anon' }) {
  const body = sanitizeText(messageBody, 1500);
  if (body.length < 5) {
    throw new Error('Message must be at least 5 characters');
  }
  const answer = sanitizeText(hiddenDetailAnswer, 800);
  const label = sanitizeText(claimantLabel || claimantUser?.display_name || 'Neighbour', 60);

  // Lost posts require an answer attempt to the hidden-detail question
  if (post.type === 'lost' && post.hidden_detail_question_en && answer.length < 3) {
    throw new Error('Please answer the owner identifying-detail question before sending.');
  }

  // Anti-harvest check
  const harvest = recordPostContactProbe(actorKey, post.id);
  const scam = detectScamPatterns(`${body} ${answer}`);

  const threadId = `thr_${randomToken(10)}`;
  const claimantToken = randomToken(24);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO relay_threads (
      id, post_id, claimant_user_id, claimant_token_hash, claimant_label,
      hidden_detail_answer_enc, status, contact_released, scam_severity, scam_flags_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`
  ).run(
    threadId,
    post.id,
    claimantUser?.id || null,
    sha256(`thread:${claimantToken}`),
    label,
    answer ? encryptField(answer) : '',
    scam.severity,
    JSON.stringify(scam.flags),
    now,
    now
  );

  const msgId = `msg_${randomToken(9)}`;
  db.prepare(
    `INSERT INTO relay_messages (id, thread_id, sender_role, sender_user_id, body, scam_severity, scam_flags_json, created_at)
     VALUES (?, ?, 'claimant', ?, ?, ?, ?, ?)`
  ).run(msgId, threadId, claimantUser?.id || null, body, scam.severity, JSON.stringify(scam.flags), now);

  if (scam.flagged || harvest.suspicious) {
    const flags = [...scam.flags];
    if (harvest.suspicious) flags.push('possible_harvesting');
    db.prepare(
      `INSERT INTO moderation_items (id, kind, target_type, target_id, related_id, severity, reason, details_json, status, created_at, updated_at)
       VALUES (?, 'scam_flag', 'thread', ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(
      `mod_${randomToken(8)}`,
      threadId,
      post.id,
      scam.severity === 'high' || harvest.suspicious ? 'high' : 'medium',
      harvest.suspicious ? 'Possible contact harvesting pattern' : `Scam pattern detected: ${flags.join(', ')}`,
      JSON.stringify({ flags, excerpt: body.slice(0, 160), uniquePostsLastHour: harvest.uniquePostsLastHour }),
      now,
      now
    );
    appendAudit(db, {
      action: 'moderation.scam_flagged',
      actorId: claimantUser?.id || 'anonymous',
      actorRole: claimantUser?.role || 'anonymous',
      targetType: 'thread',
      targetId: threadId,
      summary: `Flags: ${flags.join(', ')}`,
    });
  }

  return {
    threadId,
    claimantToken,
    scamWarning: scam.flagged ? { severity: scam.severity, flags: scam.flags } : null,
  };
}

export function canViewThreadAsPoster(thread, post, req) {
  if (req.user && post.owner_user_id && req.user.id === post.owner_user_id) return true;
  if (req.anonToken && post.anon_token_hash) {
    return safeEqual(sha256(`anon:${req.anonToken}`), post.anon_token_hash);
  }
  return false;
}

export function canViewThreadAsClaimant(thread, req) {
  if (req.user && thread.claimant_user_id && req.user.id === thread.claimant_user_id) return true;
  const threadToken = req.headers['x-thread-token'] || req.query.threadToken || '';
  if (threadToken && thread.claimant_token_hash) {
    return safeEqual(sha256(`thread:${String(threadToken).trim()}`), thread.claimant_token_hash);
  }
  return false;
}

export function serializeThreadForViewer(db, thread, post, { viewerRole }) {
  const messages = db
    .prepare('SELECT id, sender_role, body, scam_severity, scam_flags_json, created_at FROM relay_messages WHERE thread_id = ? ORDER BY created_at ASC')
    .all(thread.id)
    .map((m) => ({
      id: m.id,
      senderRole: m.sender_role,
      body: m.body,
      scamSeverity: m.scam_severity,
      scamFlags: JSON.parse(m.scam_flags_json || '[]'),
      createdAt: m.created_at,
    }));

  const isPoster = viewerRole === 'poster';
  const isApprovedClaimant = viewerRole === 'claimant' && thread.contact_released === 1 && thread.status === 'approved';
  const isMod = viewerRole === 'moderator';

  return {
    id: thread.id,
    postId: thread.post_id,
    postTitleEn: post.title_en,
    postTitleTa: post.title_ta,
    postType: post.type,
    claimantLabel: thread.claimant_label,
    status: thread.status,
    contactReleased: thread.contact_released === 1,
    handoverNote: thread.handover_note || '',
    scamSeverity: thread.scam_severity,
    scamFlags: JSON.parse(thread.scam_flags_json || '[]'),
    // Poster or moderator sees the claimant's answer to the hidden-detail question.
    // The owner's secret hiddenDetail itself is ONLY shown to the poster themselves (never claimants!).
    hiddenDetailAnswer: isPoster || isMod ? decryptField(thread.hidden_detail_answer_enc) : undefined,
    ownerHiddenDetailRef: isPoster ? decryptField(post.hidden_detail_enc) : undefined,
    // Contact details are ONLY decrypted and released to the approved claimant (or shown to poster themselves)
    releasedContact: isApprovedClaimant || isPoster ? decryptField(post.contact_enc) : null,
    messages,
    createdAt: thread.created_at,
    updatedAt: thread.updated_at,
  };
}

export function decideThread(db, { thread, post, decision, note = '', actorId = 'poster', actorRole = 'user' }) {
  if (!['approved', 'declined', 'more_info', 'blocked'].includes(decision)) {
    throw new Error('Invalid decision');
  }
  const now = new Date().toISOString();
  const contactReleased = decision === 'approved' ? 1 : 0;

  db.prepare(
    `UPDATE relay_threads SET status = ?, contact_released = ?, updated_at = ? WHERE id = ?`
  ).run(decision, contactReleased, now, thread.id);

  if (note && note.trim().length > 0) {
    const safeNote = sanitizeText(note, 1000);
    const scam = detectScamPatterns(safeNote);
    db.prepare(
      `INSERT INTO relay_messages (id, thread_id, sender_role, sender_user_id, body, scam_severity, scam_flags_json, created_at)
       VALUES (?, ?, 'poster', ?, ?, ?, ?, ?)`
    ).run(`msg_${randomToken(9)}`, thread.id, actorId === 'poster' ? null : actorId, safeNote, scam.severity, JSON.stringify(scam.flags), now);
  }

  if (decision === 'approved') {
    if (post.status === 'open') {
      db.prepare(`UPDATE posts SET status = 'matched', updated_at = ? WHERE id = ?`).run(now, post.id);
      addTimelineEvent(db, post.id, {
        eventType: 'matched',
        messageEn: 'Poster approved a contact relay request. Verification handover in progress.',
        messageTa: 'பதிவிட்டவர் ஒரு தொடர்பு கோரிக்கையை அங்கீகரித்துள்ளார். சரிபார்ப்பு நடைபெறுகிறது.',
        areaId: post.area_id,
        createdAt: now,
      });
    }
    appendAudit(db, {
      action: 'contact.released',
      actorId,
      actorRole,
      targetType: 'thread',
      targetId: thread.id,
      summary: `Contact released for single thread on post ${post.id}`,
    });
  } else {
    appendAudit(db, {
      action: `relay.${decision}`,
      actorId,
      actorRole,
      targetType: 'thread',
      targetId: thread.id,
      summary: `Poster set relay thread status to ${decision}`,
    });
  }

  return db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(thread.id);
}
