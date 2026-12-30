import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_CONFIG,
  CITY_AREAS,
  AREA_BY_ID,
  POLICY,
  RUNTIME,
  UPLOADS_DIR,
} from './config.js';
import { getDb, appendAudit, ensureDataDirs } from './db.js';
import { seedIfEmpty } from './seed.js';
import { randomToken } from './modules/crypto.js';
import {
  roundLocation,
  scrubPublicPii,
  scanUploadBuffer,
  stripImageMetadata,
  computePerceptualHash,
  hammingDistanceHex,
  contentDigest,
  inspectImageSafety,
} from './modules/privacy.js';
import {
  sanitizeText,
  detectSaleContent,
  detectScamPatterns,
  textSimilarity,
  checkRateLimit,
  verifyAuditChain,
} from './modules/moderation.js';
import {
  clusterPosts,
  filterByRadius,
  defaultRadiusForType,
  circlePolygonGeoJSON,
} from './modules/mapposts.js';
import { buildSearchIndex, matchesBilingualQuery } from './modules/tamil.js';
import {
  attachAuth,
  requireAuth,
  requireRole,
  requestOtp,
  verifyOtpAndLogin,
  publicUser,
  encryptContact,
  makeAnonToken,
  isPostOwner,
  canManagePost,
  SESSION_COOKIE,
} from './modules/auth.js';
import {
  VALID_TYPES,
  computeExpiryDate,
  addTimelineEvent,
  runLifecycleSweep,
  renewPost,
  closePost,
} from './modules/lifecycle.js';
import { findMatchesForPost } from './modules/matching.js';
import {
  createRelayThread,
  canViewThreadAsPoster,
  canViewThreadAsClaimant,
  serializeThreadForViewer,
  decideThread,
} from './modules/relay.js';
import { listVoiceProviders, transcribeVoice } from './modules/voice.js';
import { getAiStatus, draftDescription, summarizeForModerator } from './modules/ai.js';
import { generatePosterPdf, generateShareCardSvg } from './modules/poster.js';
import { buildWhatsAppShareLink, matchingAlertSubscriptions } from './modules/alerts.js';
import { evaluateMatching, evaluateAntiScam, getPilotSummary } from './modules/evaluation.js';
import { serializePostPublic, serializeRescuer } from './serialize.js';

export function createApp({ dbPath = null, seed = RUNTIME.SEED_DEMO_DATA } = {}) {
  ensureDataDirs();
  const db = getDb(dbPath);
  if (seed) {
    seedIfEmpty(db);
  }
  runLifecycleSweep(db);

  const app = express();
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Strict security headers & Content Security Policy (zero third-party trackers)
  app.use((_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
        "connect-src 'self' https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join('; ')
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), tracking=()' .replace(', tracking=()', ''));
    next();
  });

  app.use(attachAuth(db));

  // Periodic lifecycle sweep (every 6 hours)
  if (!dbPath) {
    const timer = setInterval(() => {
      try {
        runLifecycleSweep(db);
      } catch (err) {
        console.error('Lifecycle sweep error:', err);
      }
    }, 6 * 3600 * 1000);
    timer.unref();
  }

  // Multer memory storage so we scan & strip EXIF before touching disk
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: POLICY.MAX_PHOTO_BYTES, files: POLICY.MAX_PHOTOS_PER_POST },
  });

  // Serve sanitized uploads with strict nosniff header
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    })
  );

  // ---- Health & Config ----
  app.get('/api/health', (_req, res) => {
    const postCount = db.prepare('SELECT COUNT(*) as c FROM posts').get().c;
    res.json({ ok: true, appName: APP_CONFIG.APP_NAME, postCount });
  });

  app.get('/api/config', (req, res) => {
    res.json({
      appName: APP_CONFIG.APP_NAME,
      appNameTa: APP_CONFIG.APP_NAME_TA,
      taglineEn: APP_CONFIG.APP_TAGLINE_EN,
      taglineTa: APP_CONFIG.APP_TAGLINE_TA,
      cityEn: APP_CONFIG.DEFAULT_CITY_EN,
      cityTa: APP_CONFIG.DEFAULT_CITY_TA,
      defaultCenter: APP_CONFIG.DEFAULT_CENTER,
      areas: CITY_AREAS,
      mapTileUrl: RUNTIME.MAP_TILE_URL,
      mapTileAttribution: RUNTIME.MAP_TILE_ATTRIBUTION,
      policy: {
        postExpiryDays: POLICY.POST_EXPIRY_DAYS,
        photoHideAfterCloseDays: POLICY.PHOTO_HIDE_AFTER_CLOSE_DAYS,
        maxPhotosPerPost: POLICY.MAX_PHOTOS_PER_POST,
        locationPrecisionMeters: Math.round(POLICY.LOCATION_GRID_DEG * 111000),
        imageMatchDefaultEnabled: POLICY.IMAGE_MATCH_DEFAULT_ENABLED,
      },
      voiceProviders: listVoiceProviders(),
      ai: getAiStatus(),
      vapidPublicKey: RUNTIME.VAPID_PUBLIC_KEY || null,
      devShowOtp: RUNTIME.DEV_SHOW_OTP,
      privacyContact: APP_CONFIG.CONTACT_EMAIL,
      user: publicUser(req.user),
    });
  });

  // ---- Auth (OTP + RBAC) ----
  app.post('/api/auth/otp/request', (req, res) => {
    const rl = checkRateLimit(`otp:${req.ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Too many OTP requests. Try later.', retryAfterSec: rl.retryAfterSec });
    try {
      const out = requestOtp(db, req.body?.phone);
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/otp/verify', (req, res) => {
    const { challengeId, code, displayName } = req.body || {};
    const out = verifyOtpAndLogin(db, challengeId, code, displayName);
    if (!out.ok) return res.status(400).json({ error: out.error });
    res.cookie(SESSION_COOKIE, out.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: RUNTIME.NODE_ENV === 'production',
      maxAge: 14 * 24 * 60 * 60 * 1000,
    });
    res.json({ user: out.user, token: out.token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ user: null });
    const rescuer = db.prepare('SELECT id, name_en, name_ta, verified, verified_at, capacity_status FROM rescuers WHERE user_id = ?').get(req.user.id);
    res.json({ user: publicUser(req.user), rescuer: rescuer || null });
  });

  // ---- Privacy Export & Deletion (DPDP Act 2023 aligned) ----
  app.get('/api/privacy/export', requireAuth, (req, res) => {
    const posts = db.prepare('SELECT * FROM posts WHERE owner_user_id = ?').all(req.user.id).map((p) => serializePostPublic(db, p, { includeTimeline: true }));
    const threads = db.prepare('SELECT id, post_id, status, claimant_label, created_at FROM relay_threads WHERE claimant_user_id = ?').all(req.user.id);
    const alerts = db.prepare('SELECT id, label, area_id, radius_km, quiet_start, quiet_end, daily_cap, created_at FROM alert_subscriptions WHERE user_id = ?').all(req.user.id);
    appendAudit(db, {
      action: 'privacy.exported',
      actorId: req.user.id,
      actorRole: req.user.role,
      targetType: 'user',
      targetId: req.user.id,
      summary: 'User exported personal data package',
    });
    res.json({
      exportedAt: new Date().toISOString(),
      appName: APP_CONFIG.APP_NAME,
      disclaimer: 'Aligned with India DPDP Act 2023 principles. Not legal advice.',
      account: publicUser(req.user),
      posts,
      relayThreadsSent: threads,
      alertSubscriptions: alerts,
    });
  });

  app.delete('/api/privacy/account', requireAuth, (req, res) => {
    const uid = req.user.id;
    // Remove user's uploaded photos on their posts and delete posts, threads, alerts, user row
    const userPosts = db.prepare('SELECT id FROM posts WHERE owner_user_id = ?').all(uid);
    for (const p of userPosts) {
      const photos = db.prepare('SELECT filename FROM post_photos WHERE post_id = ?').all(p.id);
      for (const ph of photos) {
        const f = path.join(UPLOADS_DIR, ph.filename);
        if (ph.filename && !ph.filename.startsWith('demo-') && fs.existsSync(f)) {
          fs.unlinkSync(f);
        }
      }
      db.prepare('DELETE FROM posts WHERE id = ?').run(p.id);
    }
    db.prepare('DELETE FROM alert_subscriptions WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM relay_messages WHERE sender_user_id = ?').run(uid);
    db.prepare(`UPDATE relay_threads SET claimant_user_id = NULL, hidden_detail_answer_enc = '', claimant_label = 'Deleted user' WHERE claimant_user_id = ?`).run(uid);
    db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    appendAudit(db, {
      action: 'privacy.erased',
      actorId: 'deleted-user',
      actorRole: 'user',
      targetType: 'user',
      targetId: uid,
      summary: `Erased user account and ${userPosts.length} owned post(s)`,
    });
    res.clearCookie(SESSION_COOKIE);
    res.json({ ok: true, deletedPosts: userPosts.length });
  });

  // ---- Posts: List / Search (Tamil + transliteration) / Filters / Map Clustering ----
  app.get('/api/posts', (req, res) => {
    const {
      type,
      status,
      species,
      areaId,
      colour,
      age,
      verifiedOnly,
      q,
      dateFrom,
      lat,
      lng,
      radiusKm,
      zoom,
      includeClosed,
      limit = 100,
    } = req.query;

    const where = ["moderation_state = 'approved'"];
    const params = [];

    if (type && VALID_TYPES.includes(type)) {
      where.push('type = ?');
      params.push(type);
    }
    if (status && ['open', 'matched', 'reunited', 'adopted', 'closed', 'expired'].includes(status)) {
      where.push('status = ?');
      params.push(status);
    } else if (includeClosed !== 'true') {
      where.push("status IN ('open','matched','reunited','adopted')");
    }
    if (species && ['dog', 'cat', 'bird', 'rabbit', 'other'].includes(species)) {
      where.push('species = ?');
      params.push(species);
    }
    if (areaId && AREA_BY_ID[areaId]) {
      where.push('area_id = ?');
      params.push(areaId);
    }
    if (dateFrom) {
      where.push('last_seen_at >= ?');
      params.push(String(dateFrom));
    }
    if (verifiedOnly === 'true') {
      where.push('rescuer_id IN (SELECT id FROM rescuers WHERE verified = 1)');
    }

    let rows = db
      .prepare(`SELECT * FROM posts WHERE ${where.join(' AND ')} ORDER BY last_confirmed_at DESC LIMIT 300`)
      .all(...params);

    if (q && String(q).trim()) {
      rows = rows.filter((r) => matchesBilingualQuery(r.search_index, String(q)));
    }
    if (colour && String(colour).trim()) {
      rows = rows.filter((r) => matchesBilingualQuery(`${r.colours} ${r.markings}`, String(colour)));
    }
    if (age && String(age).trim()) {
      const a = String(age).toLowerCase();
      rows = rows.filter((r) => String(r.age_approx || '').toLowerCase().includes(a));
    }

    let serialized = rows.map((r) => serializePostPublic(db, r));
    if (lat !== undefined && lng !== undefined && radiusKm) {
      serialized = filterByRadius(serialized, Number(lat), Number(lng), Number(radiusKm));
    }

    const total = serialized.length;
    const capped = serialized.slice(0, Math.min(200, Math.max(1, Number(limit) || 100)));

    res.json({
      total,
      posts: capped,
      clusters: zoom ? clusterPosts(capped, Number(zoom)) : undefined,
      circles: capped
        .filter((p) => p.type === 'lost' && p.status === 'open')
        .map((p) => ({
          postId: p.id,
          radiusMeters: p.radiusMeters,
          geometry: circlePolygonGeoJSON(p.approxLat, p.approxLng, p.radiusMeters, 24),
        })),
    });
  });

  // Single post detail (strictly NO contact details or secret hidden detail!)
  app.get('/api/posts/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Post not found' });
    const owner = isPostOwner(row, req);
    const mod = req.user && ['moderator', 'admin'].includes(req.user.role);
    if (row.moderation_state !== 'approved' && !owner && !mod) {
      return res.status(404).json({ error: 'Post not available' });
    }
    const useImg = req.query.imageSimilarity === 'true';
    const post = serializePostPublic(db, row, { includeTimeline: true });
    const matches = ['lost', 'found'].includes(row.type)
      ? findMatchesForPost(db, row, { useImageSimilarity: useImg })
      : [];
    res.json({
      post,
      isOwner: owner,
      matches,
      imageSimilarityUsed: useImg,
      whatsappShareUrl: buildWhatsAppShareLink(row, req.query.lang === 'ta' ? 'ta' : 'en'),
    });
  });

  // Create post (photo-first, metadata stripped, anti-sale check, approximate location)
  app.post('/api/posts', upload.array('photos', POLICY.MAX_PHOTOS_PER_POST), (req, res) => {
    const rl = checkRateLimit(`post:${req.ip}`, 20, 3600 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Posting rate limit reached.', retryAfterSec: rl.retryAfterSec });

    try {
      const b = req.body || {};
      const type = VALID_TYPES.includes(b.type) ? b.type : 'lost';
      const species = ['dog', 'cat', 'bird', 'rabbit', 'other'].includes(b.species) ? b.species : 'dog';
      const areaId = AREA_BY_ID[b.areaId] ? b.areaId : CITY_AREAS[0].id;
      const area = AREA_BY_ID[areaId];

      const titleEn = scrubPublicPii(sanitizeText(b.titleEn || `${type.toUpperCase()} ${species} near ${area.nameEn}`, 120));
      const titleTa = scrubPublicPii(sanitizeText(b.titleTa || '', 120));
      const descriptionEn = scrubPublicPii(sanitizeText(b.descriptionEn || '', 1800));
      const descriptionTa = scrubPublicPii(sanitizeText(b.descriptionTa || '', 1800));
      const contact = sanitizeText(b.contact || '', 200);
      const costNote = sanitizeText(b.costNote || '', 300);

      if (descriptionEn.length < 10 && descriptionTa.length < 6) {
        return res.status(400).json({ error: 'Please add a short description in Tamil or English.' });
      }
      if (!contact) {
        return res.status(400).json({ error: 'Please add a private contact method for the relay (never shown publicly).' });
      }

      // Check rescuer verification status
      let rescuer = null;
      if (req.user) {
        rescuer = db.prepare('SELECT * FROM rescuers WHERE user_id = ? AND verified = 1').get(req.user.id);
      }
      const isVerifiedRescuer = Boolean(rescuer);

      // Anti-sale enforcement
      const saleCheck = detectSaleContent(`${titleEn} ${titleTa} ${descriptionEn} ${descriptionTa}`, {
        isVerifiedRescuer,
      });
      if (saleCheck.blocked) {
        appendAudit(db, {
          action: 'post.sale_blocked',
          actorId: req.user?.id || 'anonymous',
          actorRole: req.user?.role || 'anonymous',
          summary: `Blocked commercial/sale keywords: ${saleCheck.flags.join(', ')}`,
        });
        return res.status(400).json({
          error: 'Pet sales, breeders, and commercial promotions are strictly prohibited on this board.',
          flags: saleCheck.flags,
        });
      }
      if (costNote) {
        const costCheck = detectSaleContent(costNote, { isVerifiedRescuer, isCostNote: true });
        if (costCheck.blocked || !isVerifiedRescuer) {
          return res.status(400).json({
            error: 'Only verified rescuers may add a plain sterilisation/medical cost note. No sale prices allowed.',
          });
        }
      }

      // Lost posts require a hidden identifying detail question + answer
      const hiddenQEn = sanitizeText(b.hiddenDetailQuestionEn || '', 240);
      const hiddenQTa = sanitizeText(b.hiddenDetailQuestionTa || '', 240);
      const hiddenSecret = sanitizeText(b.hiddenDetail || '', 400);
      if (type === 'lost' && (!hiddenQEn || !hiddenSecret)) {
        return res.status(400).json({
          error: 'Lost posts must include one hidden identifying detail and question so claimants must verify ownership.',
        });
      }

      // Area privacy rounding
      const rounded = roundLocation(b.lat, b.lng, { areaId });
      const radiusMeters = Math.max(300, Math.min(5000, Number(b.radiusMeters) || defaultRadiusForType(type)));

      // Determine moderation state:
      // Adoptable posts from unverified individuals are held for moderation!
      let moderationState = 'approved';
      let moderationReason = null;
      if (type === 'adoptable' && !isVerifiedRescuer) {
        moderationState = 'pending';
        moderationReason = 'Adoption post from unverified individual held for moderation';
      } else if (saleCheck.flagged) {
        moderationState = 'flagged';
        moderationReason = `Flagged for anti-sale review: ${saleCheck.flags.join(', ')}`;
      }

      // Process photos (magic bytes, EICAR check, EXIF/metadata strip, perceptual hash, safety flags)
      const files = req.files || [];
      const processedPhotos = [];
      const dupMatches = [];
      const existingHashes = db.prepare('SELECT post_id, phash, sha256 FROM post_photos WHERE phash IS NOT NULL').all();

      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const scan = scanUploadBuffer(f.buffer);
        if (!scan.clean) {
          return res.status(400).json({ error: `Photo rejected (${scan.reason}). Upload clean JPEG, PNG, or WebP images under 5 MB.` });
        }
        const stripped = stripImageMetadata(f.buffer);
        const phash = computePerceptualHash(stripped.buffer, stripped.mime);
        const digest = contentDigest(stripped.buffer);
        const safety = inspectImageSafety(stripped.buffer, f.originalname, `${titleEn} ${descriptionEn}`);

        for (const eh of existingHashes) {
          const dist = hammingDistanceHex(phash, eh.phash);
          if (digest === eh.sha256 || dist <= 6) {
            dupMatches.push({ matchedPostId: eh.post_id, hammingDistance: dist });
          }
        }
        const savedName = `up-${randomToken(10)}.${stripped.ext}`;
        fs.writeFileSync(path.join(UPLOADS_DIR, savedName), stripped.buffer);
        processedPhotos.push({
          id: `pho_${randomToken(8)}`,
          filename: savedName,
          url: `/uploads/${savedName}`,
          mime: stripped.mime,
          bytes: stripped.buffer.length,
          position: i,
          phash,
          sha256: digest,
          stripped: stripped.stripped,
          safety,
        });
      }

      // Also check text duplicate similarity among recent open posts
      if (dupMatches.length === 0) {
        const recent = db.prepare(`SELECT id, title_en, description_en FROM posts WHERE type = ? AND species = ? AND status = 'open' ORDER BY created_at DESC LIMIT 40`).all(type, species);
        for (const rp of recent) {
          if (textSimilarity(`${titleEn} ${descriptionEn}`, `${rp.title_en} ${rp.description_en}`) >= 0.78) {
            dupMatches.push({ matchedPostId: rp.id, textMatch: true });
          }
        }
      }

      if (dupMatches.length > 0 && moderationState === 'approved') {
        moderationState = 'flagged';
        moderationReason = `Possible duplicate of ${dupMatches[0].matchedPostId}`;
      }

      const postId = `post_${randomToken(9)}`;
      const anonAuth = req.user ? null : makeAnonToken();
      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAt = computeExpiryDate(type, now);
      const lastSeenAt = b.lastSeenAt && !Number.isNaN(Date.parse(b.lastSeenAt)) ? new Date(b.lastSeenAt).toISOString() : nowIso;

      const searchIndex = buildSearchIndex([
        type, species, b.breedMix, b.colours, b.markings, titleEn, titleTa,
        descriptionEn, descriptionTa, area.nameEn, area.nameTa, b.size, b.sex, b.behaviour,
      ]);

      db.prepare(
        `INSERT INTO posts (
          id, type, status, moderation_state, moderation_reason, owner_user_id, anon_token_hash, rescuer_id,
          title_en, title_ta, description_en, description_ta, species, breed_mix, size, age_approx, sex,
          colours, markings, collar_tag, collar_note, microchip_status, behaviour, health_notes,
          vaccinated, sterilised, vet_doc_ref, cost_note, holder_status, area_id, area_label,
          approx_lat, approx_lng, precision_meters, radius_meters, last_seen_at, contact_enc,
          hidden_detail_question_en, hidden_detail_question_ta, hidden_detail_enc,
          last_confirmed_at, expires_at, ai_drafted, voice_provider, search_index, created_at, updated_at
        ) VALUES (
          ?, ?, 'open', ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?
        )`
      ).run(
        postId, type, moderationState, moderationReason,
        req.user?.id || null, anonAuth?.hash || null, rescuer?.id || null,
        titleEn, titleTa, descriptionEn, descriptionTa, species,
        sanitizeText(b.breedMix || '', 80),
        ['small', 'medium', 'large'].includes(b.size) ? b.size : 'medium',
        sanitizeText(b.ageApprox || '', 40),
        ['male', 'female', 'unknown'].includes(b.sex) ? b.sex : 'unknown',
        sanitizeText(b.colours || '', 120),
        sanitizeText(b.markings || '', 240),
        ['yes', 'no', 'unknown', 'none'].includes(b.collarTag) ? b.collarTag : 'none',
        sanitizeText(b.collarNote || '', 120),
        ['yes', 'no', 'unknown'].includes(b.microchipStatus) ? b.microchipStatus : 'unknown',
        ['friendly', 'scared', 'caution'].includes(b.behaviour) ? b.behaviour : 'friendly',
        sanitizeText(b.healthNotes || '', 400),
        b.vaccinated === 'true' || b.vaccinated === true ? 1 : 0,
        b.sterilised === 'true' || b.sterilised === true ? 1 : 0,
        isVerifiedRescuer ? sanitizeText(b.vetDocRef || '', 100) : null,
        isVerifiedRescuer ? costNote : null,
        ['with_finder', 'at_clinic', 'at_shelter'].includes(b.holderStatus) ? b.holderStatus : null,
        areaId, `${area.nameEn} / ${area.nameTa}`,
        rounded.approxLat, rounded.approxLng, rounded.precisionMeters, radiusMeters,
        lastSeenAt, encryptContact(contact),
        hiddenQEn || null, hiddenQTa || null, hiddenSecret ? encryptContact(hiddenSecret) : null,
        nowIso, expiresAt, b.aiDrafted === 'true' ? 1 : 0, sanitizeText(b.voiceProvider || '', 24) || null,
        searchIndex, nowIso, nowIso
      );

      for (const p of processedPhotos) {
        db.prepare(
          `INSERT INTO post_photos (
            id, post_id, filename, url, mime, bytes, position, phash, sha256,
            metadata_stripped, safety_flags_json, has_graphic_warning, requires_face_blur, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          p.id, postId, p.filename, p.url, p.mime, p.bytes, p.position, p.phash, p.sha256,
          JSON.stringify(p.stripped), JSON.stringify(p.safety.flags),
          p.safety.hasGraphicWarning ? 1 : 0, p.safety.requiresFaceBlur ? 1 : 0, nowIso
        );

        if (p.safety.flags.length > 0) {
          db.prepare(
            `INSERT INTO moderation_items (id, kind, target_type, target_id, severity, reason, details_json, status, created_at, updated_at)
             VALUES (?, 'image_safety', 'post', ?, 'medium', ?, ?, 'open', ?, ?)`
          ).run(
            `mod_${randomToken(8)}`, postId,
            `Photo safety flags: ${p.safety.flags.join(', ')}`,
            JSON.stringify({ photoId: p.id, flags: p.safety.flags }),
            nowIso, nowIso
          );
        }
      }

      addTimelineEvent(db, postId, {
        eventType: 'created',
        messageEn: `${type.toUpperCase()} post created in ${area.nameEn} (approximate location only).`,
        messageTa: `${area.nameTa} பகுதியில் ${type} பதிவு உருவாக்கப்பட்டது.`,
        areaId,
        createdAt: nowIso,
      });

      if (moderationState === 'pending') {
        db.prepare(
          `INSERT INTO moderation_items (id, kind, target_type, target_id, severity, reason, status, created_at, updated_at)
           VALUES (?, 'adoption_review', 'post', ?, 'medium', ?, 'open', ?, ?)`
        ).run(`mod_${randomToken(8)}`, postId, moderationReason, nowIso, nowIso);
      } else if (dupMatches.length > 0) {
        db.prepare(
          `INSERT INTO moderation_items (id, kind, target_type, target_id, related_id, severity, reason, details_json, status, created_at, updated_at)
           VALUES (?, 'duplicate_image', 'post', ?, ?, 'medium', ?, ?, 'open', ?, ?)`
        ).run(
          `mod_${randomToken(8)}`, postId, dupMatches[0].matchedPostId, moderationReason,
          JSON.stringify(dupMatches[0]), nowIso, nowIso
        );
      }

      appendAudit(db, {
        action: 'post.created',
        actorId: req.user?.id || 'anonymous',
        actorRole: req.user?.role || 'anonymous',
        targetType: 'post',
        targetId: postId,
        summary: `Created ${type} (${moderationState}) with ${processedPhotos.length} metadata-stripped photo(s)`,
      });

      const createdRow = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
      const alertMatches = moderationState === 'approved' ? matchingAlertSubscriptions(db, createdRow) : [];

      res.status(201).json({
        post: serializePostPublic(db, createdRow, { includeTimeline: true }),
        anonPostToken: anonAuth?.token || null,
        moderationState,
        moderationReason,
        duplicateDetected: dupMatches.length > 0,
        photosMetadataStripped: processedPhotos.map((p) => ({ id: p.id, strippedSegments: p.stripped })),
        alertMatchesCount: alertMatches.length,
        whatsappShareUrl: buildWhatsAppShareLink(createdRow, b.lang === 'ta' ? 'ta' : 'en'),
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // One-tap renew
  app.post('/api/posts/:id/renew', (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (!canManagePost(post, req)) return res.status(403).json({ error: 'Only the poster or moderator can renew this post' });
    const updated = renewPost(db, post, req.user?.id || 'poster', req.user?.role || 'user');
    res.json({ post: serializePostPublic(db, updated, { includeTimeline: true }) });
  });

  // One-tap close ("reunited" / "adopted" / "closed")
  app.post('/api/posts/:id/close', (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (!canManagePost(post, req)) return res.status(403).json({ error: 'Only the poster or moderator can close this post' });
    try {
      const outcome = req.body?.outcome || (post.type === 'adoptable' ? 'adopted' : 'reunited');
      const note = sanitizeText(req.body?.note || '', 400);
      const updated = closePost(db, post, outcome, note, req.user?.id || 'poster', req.user?.role || 'user');
      res.json({ post: serializePostPublic(db, updated, { includeTimeline: true }) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Add public sighting / status update (no personal details)
  app.post('/api/posts/:id/sightings', (req, res) => {
    const rl = checkRateLimit(`sight:${req.ip}`, 15, 3600 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Rate limit exceeded' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const note = scrubPublicPii(sanitizeText(req.body?.note || '', 300));
    if (note.length < 4) return res.status(400).json({ error: 'Please add a short observation.' });
    const areaId = AREA_BY_ID[req.body?.areaId] ? req.body.areaId : post.area_id;
    const area = AREA_BY_ID[areaId];
    addTimelineEvent(db, post.id, {
      eventType: 'sighting',
      messageEn: `Sighting near ${area.nameEn}: ${note}`,
      messageTa: `${area.nameTa} அருகே பார்க்கப்பட்டது: ${note}`,
      areaId,
    });
    res.status(201).json({ ok: true });
  });

  // Match decision (human confirmation only — never auto-contact)
  app.post('/api/posts/:id/matches/decision', (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (!canManagePost(post, req)) return res.status(403).json({ error: 'Only the poster can record a match decision' });
    const { candidateId, decision, score = 0 } = req.body || {};
    if (!['possible', 'dismissed', 'confirmed'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid decision' });
    }
    const lostId = post.type === 'lost' ? post.id : candidateId;
    const foundId = post.type === 'lost' ? candidateId : post.id;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO match_decisions (id, lost_post_id, found_post_id, decision, score, decided_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(lost_post_id, found_post_id) DO UPDATE SET decision = excluded.decision, decided_by = excluded.decided_by`
    ).run(`md_${randomToken(8)}`, lostId, foundId, decision, Number(score) || 0, req.user?.id || 'poster', now);

    if (decision === 'confirmed') {
      db.prepare(`UPDATE posts SET status = 'matched', updated_at = ? WHERE id = ?`).run(now, post.id);
      addTimelineEvent(db, post.id, {
        eventType: 'matched',
        messageEn: 'Poster marked a possible match for verification.',
        messageTa: 'பதிவிட்டவர் சாத்தியமான பொருத்தத்தை சரிபார்ப்பிற்காக குறித்தார்.',
        areaId: post.area_id,
      });
    }
    res.json({ ok: true });
  });

  // Printable poster PDF (with QR code) & WhatsApp live-status share card SVG
  app.get('/api/posts/:id/poster.pdf', async (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post || post.moderation_state !== 'approved') return res.status(404).json({ error: 'Post not found' });
    const photo = db.prepare('SELECT * FROM post_photos WHERE post_id = ? ORDER BY position ASC LIMIT 1').get(post.id);
    const pdf = await generatePosterPdf(post, photo);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${APP_CONFIG.APP_NAME.toLowerCase().replace(/\s+/g, '-')}-${post.id}.pdf"`);
    res.send(pdf);
  });

  app.get('/api/posts/:id/share-card.svg', (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post || post.moderation_state !== 'approved') return res.status(404).json({ error: 'Post not found' });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(generateShareCardSvg(post));
  });

  // Report post
  app.post('/api/posts/:id/report', (req, res) => {
    const rl = checkRateLimit(`report:${req.ip}`, 15, 3600 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Rate limit exceeded' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const reason = sanitizeText(req.body?.reason || 'Reported by community member', 400);
    const now = new Date().toISOString();
    const id = `mod_${randomToken(8)}`;
    db.prepare(
      `INSERT INTO moderation_items (id, kind, target_type, target_id, severity, reason, status, created_at, updated_at)
       VALUES (?, 'user_report', 'post', ?, 'medium', ?, 'open', ?, ?)`
    ).run(id, post.id, reason, now, now);
    appendAudit(db, {
      action: 'post.reported',
      actorId: req.user?.id || 'anonymous',
      actorRole: req.user?.role || 'anonymous',
      targetType: 'post',
      targetId: post.id,
      summary: reason.slice(0, 120),
    });
    res.status(201).json({ ok: true, reportId: id });
  });

  // ---- Relay Messaging & Hidden-Detail Gate ----
  app.post('/api/posts/:id/relay', (req, res) => {
    const rl = checkRateLimit(`relay:${req.user?.id || req.ip}`, POLICY.RELAY_RATE_LIMIT_PER_HOUR, 3600 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Message rate limit exceeded. Try later.', retryAfterSec: rl.retryAfterSec });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post || post.moderation_state !== 'approved') return res.status(404).json({ error: 'Post not found' });
    try {
      const out = createRelayThread(db, {
        post,
        claimantUser: req.user || null,
        claimantLabel: req.body?.claimantLabel,
        hiddenDetailAnswer: req.body?.hiddenDetailAnswer,
        messageBody: req.body?.message,
        actorKey: req.user?.id || req.ip,
      });
      res.status(201).json(out);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/inbox', requireAuth, (req, res) => {
    // Threads on posts owned by current user
    const receivedRows = db
      .prepare(
        `SELECT t.* FROM relay_threads t
         JOIN posts p ON p.id = t.post_id
         WHERE p.owner_user_id = ?
         ORDER BY t.updated_at DESC`
      )
      .all(req.user.id);

    const sentRows = db
      .prepare(`SELECT * FROM relay_threads WHERE claimant_user_id = ? ORDER BY updated_at DESC`)
      .all(req.user.id);

    const received = receivedRows.map((t) => {
      const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(t.post_id);
      return serializeThreadForViewer(db, t, p, { viewerRole: 'poster' });
    });
    const sent = sentRows.map((t) => {
      const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(t.post_id);
      return serializeThreadForViewer(db, t, p, { viewerRole: 'claimant' });
    });

    res.json({ received, sent });
  });

  app.get('/api/threads/:threadId', (req, res) => {
    const thread = db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(req.params.threadId);
    if (!thread) return res.status(404).json({ error: 'Thread not found' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(thread.post_id);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const asPoster = canViewThreadAsPoster(thread, post, req);
    const asClaimant = canViewThreadAsClaimant(thread, req);
    const asMod = req.user && ['moderator', 'admin'].includes(req.user.role);
    if (!asPoster && !asClaimant && !asMod) {
      return res.status(403).json({ error: 'Access denied to this relay conversation' });
    }
    const viewerRole = asPoster ? 'poster' : asMod ? 'moderator' : 'claimant';
    res.json({ thread: serializeThreadForViewer(db, thread, post, { viewerRole }) });
  });

  app.post('/api/threads/:threadId/decide', (req, res) => {
    const thread = db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(req.params.threadId);
    if (!thread) return res.status(404).json({ error: 'Thread not found' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(thread.post_id);
    if (!canViewThreadAsPoster(thread, post, req)) {
      return res.status(403).json({ error: 'Only the poster can approve or decline contact release' });
    }
    try {
      const updated = decideThread(db, {
        thread,
        post,
        decision: req.body?.decision,
        note: req.body?.note || '',
        actorId: req.user?.id || 'poster',
        actorRole: req.user?.role || 'user',
      });
      res.json({ thread: serializeThreadForViewer(db, updated, post, { viewerRole: 'poster' }) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/threads/:threadId/messages', (req, res) => {
    const thread = db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(req.params.threadId);
    if (!thread) return res.status(404).json({ error: 'Thread not found' });
    if (thread.status === 'blocked' || thread.status === 'declined') {
      return res.status(400).json({ error: 'This conversation is closed.' });
    }
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(thread.post_id);
    const asPoster = canViewThreadAsPoster(thread, post, req);
    const asClaimant = canViewThreadAsClaimant(thread, req);
    if (!asPoster && !asClaimant) {
      return res.status(403).json({ error: 'Not authorized for this conversation' });
    }
    const body = sanitizeText(req.body?.body || '', 1500);
    if (body.length < 2) return res.status(400).json({ error: 'Message cannot be empty' });
    const scam = detectScamPatterns(body);
    const now = new Date().toISOString();
    const msgId = `msg_${randomToken(9)}`;
    db.prepare(
      `INSERT INTO relay_messages (id, thread_id, sender_role, sender_user_id, body, scam_severity, scam_flags_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(msgId, thread.id, asPoster ? 'poster' : 'claimant', req.user?.id || null, body, scam.severity, JSON.stringify(scam.flags), now);
    db.prepare(`UPDATE relay_threads SET updated_at = ?, scam_severity = CASE WHEN ? = 'high' THEN 'high' ELSE scam_severity END WHERE id = ?`).run(now, scam.severity, thread.id);

    if (scam.flagged) {
      db.prepare(
        `INSERT INTO moderation_items (id, kind, target_type, target_id, related_id, severity, reason, details_json, status, created_at, updated_at)
         VALUES (?, 'scam_flag', 'thread', ?, ?, ?, ?, ?, 'open', ?, ?)`
      ).run(
        `mod_${randomToken(8)}`, thread.id, post.id, scam.severity === 'high' ? 'high' : 'medium',
        `Scam pattern in reply: ${scam.flags.join(', ')}`,
        JSON.stringify({ flags: scam.flags, excerpt: body.slice(0, 140) }), now, now
      );
    }
    res.status(201).json({ ok: true, scamWarning: scam.flagged ? { severity: scam.severity, flags: scam.flags } : null });
  });

  app.post('/api/threads/:threadId/handover', (req, res) => {
    const thread = db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(req.params.threadId);
    if (!thread) return res.status(404).json({ error: 'Thread not found' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(thread.post_id);
    if (!canViewThreadAsPoster(thread, post, req) && !canViewThreadAsClaimant(thread, req)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const note = sanitizeText(req.body?.note || '', 500);
    db.prepare('UPDATE relay_threads SET handover_note = ?, updated_at = ? WHERE id = ?').run(note, new Date().toISOString(), thread.id);
    res.json({ ok: true, handoverNote: note });
  });

  app.post('/api/threads/:threadId/block', requireAuth, (req, res) => {
    const thread = db.prepare('SELECT * FROM relay_threads WHERE id = ?').get(req.params.threadId);
    if (!thread) return res.status(404).json({ error: 'Thread not found' });
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(thread.post_id);
    if (!canViewThreadAsPoster(thread, post, req) && !canViewThreadAsClaimant(thread, req)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE relay_threads SET status = 'blocked', contact_released = 0, updated_at = ? WHERE id = ?`).run(now, thread.id);
    db.prepare(
      `INSERT INTO blocks (id, blocker_user_id, blocked_thread_id, blocked_user_id, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(`blk_${randomToken(8)}`, req.user.id, thread.id, thread.claimant_user_id || null, sanitizeText(req.body?.reason || '', 200), now);
    appendAudit(db, {
      action: 'relay.blocked',
      actorId: req.user.id,
      actorRole: req.user.role,
      targetType: 'thread',
      targetId: thread.id,
      summary: 'Conversation blocked by participant',
    });
    res.json({ ok: true });
  });

  // ---- Verified Rescuers & Shelters ----
  app.get('/api/rescuers', (_req, res) => {
    const rows = db.prepare('SELECT * FROM rescuers WHERE verified = 1 ORDER BY name_en ASC').all();
    res.json({ rescuers: rows.map((r) => serializeRescuer(db, r)) });
  });

  app.get('/api/rescuers/:id', (req, res) => {
    const r = db.prepare('SELECT * FROM rescuers WHERE id = ?').get(req.params.id);
    if (!r) return res.status(404).json({ error: 'Rescuer not found' });
    const posts = db
      .prepare(`SELECT * FROM posts WHERE rescuer_id = ? AND type = 'adoptable' AND status = 'open' AND moderation_state = 'approved' ORDER BY created_at DESC`)
      .all(r.id)
      .map((p) => serializePostPublic(db, p));
    res.json({ rescuer: serializeRescuer(db, r), posts });
  });

  app.post('/api/rescuers/apply', requireAuth, (req, res) => {
    const b = req.body || {};
    const areaId = AREA_BY_ID[b.areaId] ? b.areaId : CITY_AREAS[0].id;
    const id = `res_${randomToken(8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO rescuers (
        id, user_id, name_en, name_ta, type, area_id, accepts, registration_number, registration_type,
        references_note, history_note, contact_method, contact_enc, capacity_status, verified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'relay', ?, 'open', 0, ?, ?)`
    ).run(
      id, req.user.id,
      sanitizeText(b.nameEn || req.user.display_name, 100),
      sanitizeText(b.nameTa || b.nameEn || req.user.display_name, 100),
      ['shelter', 'rescuer', 'foster_network'].includes(b.type) ? b.type : 'rescuer',
      areaId,
      sanitizeText(b.accepts || 'dog,cat', 60),
      sanitizeText(b.registrationNumber || '', 80),
      sanitizeText(b.registrationType || '', 80),
      sanitizeText(b.referencesNote || '', 300),
      sanitizeText(b.historyNote || '', 300),
      encryptContact(sanitizeText(b.contact || 'Relay via board', 200)),
      now, now
    );
    db.prepare(
      `INSERT INTO moderation_items (id, kind, target_type, target_id, severity, reason, status, created_at, updated_at)
       VALUES (?, 'adoption_review', 'rescuer', ?, 'medium', 'New rescuer verification application', 'open', ?, ?)`
    ).run(`mod_${randomToken(8)}`, id, now, now);
    res.status(201).json({ ok: true, rescuerId: id, status: 'pending_verification' });
  });

  // Follow-up reminders (30/90 days after adoption)
  app.get('/api/followups', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT f.*, p.title_en, p.title_ta FROM followups f
         JOIN posts p ON p.id = f.post_id
         WHERE p.owner_user_id = ? OR f.adopter_user_id = ?
         ORDER BY f.due_at ASC`
      )
      .all(req.user.id, req.user.id);
    res.json({ followups: rows });
  });

  // ---- Directory & Sourced Resources ----
  app.get('/api/directory', (req, res) => {
    const { category, areaId } = req.query;
    const where = ['1=1'];
    const params = [];
    if (category) {
      where.push('category = ?');
      params.push(String(category));
    }
    if (areaId && AREA_BY_ID[areaId]) {
      where.push('area_id = ?');
      params.push(String(areaId));
    }
    const rows = db.prepare(`SELECT * FROM directory_entries WHERE ${where.join(' AND ')} ORDER BY is_demo ASC, name_en ASC`).all(...params);
    res.json({
      entries: rows.map((d) => ({
        id: d.id,
        category: d.category,
        nameEn: d.name_en,
        nameTa: d.name_ta,
        areaId: d.area_id,
        hoursEn: d.hours_en,
        hoursTa: d.hours_ta,
        services: JSON.parse(d.services_json || '[]'),
        contactDisplay: d.contact_display,
        sourceName: d.source_name,
        sourceUrl: d.source_url,
        verifiedAt: d.verified_at,
        isDemo: d.is_demo === 1,
      })),
    });
  });

  app.post('/api/directory/:id/report', (req, res) => {
    const entry = db.prepare('SELECT id, name_en FROM directory_entries WHERE id = ?').get(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Entry not found' });
    const now = new Date().toISOString();
    const note = sanitizeText(req.body?.note || 'Incorrect directory information reported', 300);
    db.prepare(
      `INSERT INTO moderation_items (id, kind, target_type, target_id, severity, reason, status, created_at, updated_at)
       VALUES (?, 'directory_correction', 'directory', ?, 'low', ?, 'open', ?, ?)`
    ).run(`mod_${randomToken(8)}`, entry.id, note, now, now);
    res.status(201).json({ ok: true });
  });

  app.get('/api/resources', (_req, res) => {
    const rows = db.prepare('SELECT * FROM resources ORDER BY sort_order ASC').all();
    res.json({
      resources: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        category: r.category,
        titleEn: r.title_en,
        titleTa: r.title_ta,
        summaryEn: r.summary_en,
        summaryTa: r.summary_ta,
        bodyEn: r.body_en,
        bodyTa: r.body_ta,
        sourceName: r.source_name,
        sourceUrl: r.source_url,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
      })),
    });
  });

  // ---- Community Animals (optional module, approximate area only) ----
  app.get('/api/community-animals', (_req, res) => {
    const rows = db.prepare('SELECT * FROM community_animals ORDER BY updated_at DESC').all();
    res.json({
      records: rows.map((c) => ({
        id: c.id,
        codeName: c.code_name,
        areaId: c.area_id,
        approxLat: c.approx_lat,
        approxLng: c.approx_lng,
        species: c.species,
        descriptionEn: c.description_en,
        descriptionTa: c.description_ta || c.description_en,
        abcStatus: c.abc_status,
        arvStatus: c.arv_status,
        lastVaccinatedAt: c.last_vaccinated_at,
        nextDueAt: c.next_due_at,
        earNotched: c.ear_notched === 1,
        vetVisits: JSON.parse(c.vet_visits_json || '[]'),
        careNotes: c.care_notes || '',
        feederCount: c.feeder_count,
        updatedAt: c.updated_at,
      })),
      neutralityNoteEn: 'Approximate ward areas only — exact feeding spots are never displayed to protect animals and feeders. This board does not adjudicate feeding or bite disputes.',
      neutralityNoteTa: 'தோராயமான பகுதி மட்டுமே காட்டப்படும் — விலங்குகள் மற்றும் பராமரிப்பாளர்களின் பாதுகாப்பிற்காக துல்லியமான இடங்கள் மறைக்கப்படும்.',
    });
  });

  app.post('/api/community-animals', requireAuth, (req, res) => {
    const b = req.body || {};
    const areaId = AREA_BY_ID[b.areaId] ? b.areaId : CITY_AREAS[0].id;
    const area = AREA_BY_ID[areaId];
    const r = roundLocation(area.lat, area.lng, { areaId });
    const id = `com_${randomToken(8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO community_animals (
        id, code_name, area_id, approx_lat, approx_lng, species, description_en, description_ta,
        abc_status, arv_status, last_vaccinated_at, next_due_at, ear_notched, care_notes,
        feeder_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      sanitizeText(b.codeName || 'Community Animal', 80),
      areaId,
      r.approxLat,
      r.approxLng,
      ['dog', 'cat', 'other'].includes(b.species) ? b.species : 'dog',
      scrubPublicPii(sanitizeText(b.descriptionEn || '', 500)),
      scrubPublicPii(sanitizeText(b.descriptionTa || '', 500)),
      ['sterilised', 'pending', 'unknown', 'not_eligible'].includes(b.abcStatus) ? b.abcStatus : 'unknown',
      ['current', 'due', 'unknown'].includes(b.arvStatus) ? b.arvStatus : 'unknown',
      b.lastVaccinatedAt || null,
      b.nextDueAt || null,
      b.earNotched ? 1 : 0,
      scrubPublicPii(sanitizeText(b.careNotes || '', 300)),
      Math.max(1, Number(b.feederCount) || 1),
      now,
      now
    );
    res.status(201).json({ ok: true, id });
  });

  // ---- Opt-in Area Alerts ----
  app.post('/api/alerts', (req, res) => {
    const b = req.body || {};
    const areaId = AREA_BY_ID[b.areaId] ? b.areaId : CITY_AREAS[0].id;
    const area = AREA_BY_ID[areaId];
    const id = `alr_${randomToken(8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO alert_subscriptions (
        id, user_id, label, area_id, lat, lng, radius_km, types_json,
        quiet_start, quiet_end, daily_cap, push_endpoint, push_keys_json, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      id, req.user?.id || null,
      sanitizeText(b.label || `${area.nameEn} area alert`, 80),
      areaId, area.lat, area.lng,
      Math.max(1, Math.min(10, Number(b.radiusKm) || 3)),
      JSON.stringify(Array.isArray(b.types) && b.types.length ? b.types : ['lost', 'found']),
      b.quietStart || POLICY.ALERT_QUIET_HOURS_DEFAULT.start,
      b.quietEnd || POLICY.ALERT_QUIET_HOURS_DEFAULT.end,
      Math.max(1, Math.min(10, Number(b.dailyCap) || POLICY.ALERT_DEFAULT_CAP_PER_DAY)),
      b.pushSubscription?.endpoint || null,
      b.pushSubscription?.keys ? JSON.stringify(b.pushSubscription.keys) : null,
      now
    );
    res.status(201).json({ ok: true, alertId: id, note: 'No bulk messaging provider is active by default; WhatsApp links are sent manually from your own phone.' });
  });

  // ---- Voice Description Adapter ----
  app.post('/api/voice/transcribe', async (req, res) => {
    const rl = checkRateLimit(`voice:${req.ip}`, 30, 3600 * 1000);
    if (!rl.allowed) return res.status(429).json({ error: 'Rate limit exceeded' });
    const out = await transcribeVoice({
      provider: req.body?.provider || 'offline',
      lang: req.body?.lang === 'en' ? 'en' : 'ta',
      audioBase64: req.body?.audioBase64 || '',
      fallbackText: req.body?.fallbackText || '',
    });
    res.json(out);
  });

  // ---- Optional AI Helper ----
  app.post('/api/ai/draft-description', async (req, res) => {
    const out = await draftDescription({
      notes: req.body?.notes || '',
      fields: req.body?.fields || {},
    });
    res.json(out);
  });

  // ---- Aggregate Public Stats (no individual data!) ----
  app.get('/api/stats', (_req, res) => {
    const byType = db.prepare(`SELECT type, COUNT(*) as count FROM posts WHERE moderation_state = 'approved' GROUP BY type`).all();
    const byArea = db
      .prepare(
        `SELECT area_id,
                SUM(CASE WHEN status IN ('open','matched') THEN 1 ELSE 0 END) as active,
                SUM(CASE WHEN status = 'reunited' THEN 1 ELSE 0 END) as reunited,
                SUM(CASE WHEN status = 'adopted' THEN 1 ELSE 0 END) as adopted
         FROM posts WHERE moderation_state = 'approved'
         GROUP BY area_id`
      )
      .all();
    const byMonth = db
      .prepare(
        `SELECT substr(created_at, 1, 7) as month,
                COUNT(*) as created,
                SUM(CASE WHEN status = 'reunited' THEN 1 ELSE 0 END) as reunited,
                SUM(CASE WHEN status = 'adopted' THEN 1 ELSE 0 END) as adopted
         FROM posts GROUP BY month ORDER BY month DESC LIMIT 6`
      )
      .all();
    const totals = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status IN ('open','matched') AND moderation_state = 'approved' THEN 1 ELSE 0 END) as active,
           SUM(CASE WHEN status = 'reunited' THEN 1 ELSE 0 END) as reunited,
           SUM(CASE WHEN status = 'adopted' THEN 1 ELSE 0 END) as adopted,
           SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) as expired
         FROM posts`
      )
      .get();
    const verifiedRescuers = db.prepare('SELECT COUNT(*) as c FROM rescuers WHERE verified = 1').get().c;
    res.json({ totals: { ...totals, verifiedRescuers }, byType, byArea, byMonth });
  });

  // ---- Evaluation & Pilot Metrics ----
  app.get('/api/evaluation', (_req, res) => {
    res.json({
      matching: evaluateMatching({ pairCount: 110, threshold: 0.55 }),
      antiScam: evaluateAntiScam(),
      pilot: getPilotSummary(db),
    });
  });

  // ---- Moderation & Admin Console ----
  app.get('/api/moderation/queue', requireRole('moderator', 'admin'), (_req, res) => {
    const items = db.prepare(`SELECT * FROM moderation_items ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100`).all();
    const auditRows = db.prepare('SELECT * FROM audit_logs ORDER BY id ASC').all();
    const chain = verifyAuditChain(auditRows);
    const pendingRescuers = db.prepare('SELECT * FROM rescuers WHERE verified = 0 ORDER BY created_at DESC').all();
    res.json({
      items: items.map((m) => ({
        id: m.id,
        kind: m.kind,
        targetType: m.target_type,
        targetId: m.target_id,
        relatedId: m.related_id,
        severity: m.severity,
        reason: m.reason,
        details: JSON.parse(m.details_json || '{}'),
        status: m.status,
        resolutionNote: m.resolution_note,
        createdAt: m.created_at,
      })),
      pendingRescuers: pendingRescuers.map((r) => serializeRescuer(db, r)),
      auditChain: chain,
      recentAudit: auditRows.slice(-30).reverse(),
    });
  });

  app.post('/api/moderation/items/:id/resolve', requireRole('moderator', 'admin'), (req, res) => {
    const item = db.prepare('SELECT * FROM moderation_items WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    const { action = 'dismiss', note = '' } = req.body || {};
    const now = new Date().toISOString();
    const safeNote = sanitizeText(note, 400);

    if (item.target_type === 'post') {
      if (action === 'approve') {
        db.prepare(`UPDATE posts SET moderation_state = 'approved', moderation_reason = NULL, updated_at = ? WHERE id = ?`).run(now, item.target_id);
      } else if (action === 'remove') {
        db.prepare(`UPDATE posts SET moderation_state = 'removed', moderation_reason = ?, status = 'closed', updated_at = ? WHERE id = ?`).run(safeNote || item.reason, now, item.target_id);
      }
    } else if (item.target_type === 'thread' && action === 'block_thread') {
      db.prepare(`UPDATE relay_threads SET status = 'blocked', contact_released = 0, updated_at = ? WHERE id = ?`).run(now, item.target_id);
    }

    const nextStatus = action === 'dismiss' ? 'dismissed' : 'resolved';
    db.prepare(`UPDATE moderation_items SET status = ?, resolution_note = ?, resolved_by = ?, updated_at = ? WHERE id = ?`).run(
      nextStatus, safeNote, req.user.id, now, item.id
    );
    appendAudit(db, {
      action: `moderation.${action}`,
      actorId: req.user.id,
      actorRole: req.user.role,
      targetType: item.target_type,
      targetId: item.target_id,
      summary: safeNote || `Resolved moderation item ${item.id} (${action})`,
    });
    res.json({ ok: true, status: nextStatus });
  });

  app.post('/api/moderation/items/:id/ai-summary', requireRole('moderator', 'admin'), async (req, res) => {
    const item = db.prepare('SELECT * FROM moderation_items WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    let messages = [];
    if (item.target_type === 'thread') {
      messages = db.prepare('SELECT sender_role as senderRole, body FROM relay_messages WHERE thread_id = ?').all(item.target_id);
    }
    const details = JSON.parse(item.details_json || '{}');
    const out = await summarizeForModerator({ messages, flags: details.flags || [] });
    res.json(out);
  });

  app.post('/api/admin/rescuers/:id/verify', requireRole('admin', 'moderator'), (req, res) => {
    const rescuer = db.prepare('SELECT * FROM rescuers WHERE id = ?').get(req.params.id);
    if (!rescuer) return res.status(404).json({ error: 'Rescuer not found' });
    const verified = req.body?.verified === false ? 0 : 1;
    const now = new Date();
    const recheck = new Date(now.getTime() + POLICY.RESCUER_RECHECK_DAYS * 86400 * 1000).toISOString();
    db.prepare(
      `UPDATE rescuers SET verified = ?, verified_at = ?, recheck_due_at = ?, verification_notes = ?, updated_at = ? WHERE id = ?`
    ).run(verified, verified ? now.toISOString() : null, verified ? recheck : null, sanitizeText(req.body?.note || '', 300), now.toISOString(), rescuer.id);
    if (verified && rescuer.user_id) {
      db.prepare(`UPDATE users SET role = 'verified_rescuer', updated_at = ? WHERE id = ? AND role = 'user'`).run(now.toISOString(), rescuer.user_id);
    }
    appendAudit(db, {
      action: verified ? 'rescuer.verified' : 'rescuer.unverified',
      actorId: req.user.id,
      actorRole: req.user.role,
      targetType: 'rescuer',
      targetId: rescuer.id,
      summary: sanitizeText(req.body?.note || `Set verified=${verified}`, 200),
    });
    res.json({ ok: true, verified: Boolean(verified) });
  });

  app.post('/api/admin/sweep', requireRole('admin', 'moderator'), (_req, res) => {
    res.json(runLifecycleSweep(db));
  });

  // ---- Serve built PWA frontend ----
  const distDir = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api|\/uploads).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, db };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { app } = createApp();
  app.listen(RUNTIME.PORT, () => {
    console.log(`${APP_CONFIG.APP_NAME} running at http://localhost:${RUNTIME.PORT}`);
  });
}
