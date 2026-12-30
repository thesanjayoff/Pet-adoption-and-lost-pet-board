/**
 * Lost <-> Found Matching Engine
 * Scores candidate pairs using species, size, colours/markings, approximate distance,
 * time proximity, and optional perceptual-hash image similarity (OFF by default).
 * Never auto-contacts posters — returns ranked suggestions for human decision.
 */
import { haversineKm } from './mapposts.js';
import { hammingDistanceHex } from './privacy.js';
import { foldPhonetic } from './tamil.js';

function tokenSet(str = '') {
  return new Set(
    foldPhonetic(str)
      .split(/\s+/)
      .filter((t) => t.length >= 3)
  );
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

export function scoreLostFoundPair(lost, found, { useImageSimilarity = false } = {}) {
  const reasons = [];
  let score = 0;

  // Species must match (hard filter with tiny fallback score only if 'other')
  if (!lost.species || !found.species || lost.species !== found.species) {
    return { score: 0, reasons: ['species_mismatch'], components: { species: 0 } };
  }
  score += 0.25;
  reasons.push('species_match');

  // Size match
  let sizeScore = 0;
  if (lost.size && found.size) {
    if (lost.size === found.size) {
      sizeScore = 0.14;
      reasons.push('size_match');
    } else if (
      (lost.size === 'medium' && (found.size === 'small' || found.size === 'large')) ||
      (found.size === 'medium' && (lost.size === 'small' || lost.size === 'large'))
    ) {
      sizeScore = 0.05;
    }
  } else {
    sizeScore = 0.06;
  }
  score += sizeScore;

  // Colour & markings overlap
  const lostColours = tokenSet(`${lost.colours || ''} ${lost.markings || ''}`);
  const foundColours = tokenSet(`${found.colours || ''} ${found.markings || ''}`);
  const colourOverlap = jaccard(lostColours, foundColours);
  const colourScore = Math.min(0.24, colourOverlap * 0.34);
  if (colourOverlap >= 0.2) reasons.push('markings_overlap');
  score += colourScore;

  // Sex agreement bonus (weak because finders often guess)
  let sexScore = 0;
  if (lost.sex && found.sex && lost.sex !== 'unknown' && found.sex !== 'unknown') {
    sexScore = lost.sex === found.sex ? 0.06 : -0.05;
    if (sexScore > 0) reasons.push('sex_match');
  }
  score += sexScore;

  // Geographic proximity
  let distKm = 999;
  let geoScore = 0;
  if (
    Number.isFinite(lost.approxLat) && Number.isFinite(lost.approxLng) &&
    Number.isFinite(found.approxLat) && Number.isFinite(found.approxLng)
  ) {
    distKm = haversineKm(lost.approxLat, lost.approxLng, found.approxLat, found.approxLng);
    if (distKm <= 1.5) {
      geoScore = 0.20;
      reasons.push('very_close_area');
    } else if (distKm <= 3.5) {
      geoScore = 0.14;
      reasons.push('nearby_area');
    } else if (distKm <= 7) {
      geoScore = 0.07;
    }
  } else if (lost.areaId && lost.areaId === found.areaId) {
    geoScore = 0.16;
    reasons.push('same_area');
  }
  score += geoScore;

  // Time proximity (found usually at or after lost date; slight tolerance for clock errors)
  let timeScore = 0;
  const lostMs = new Date(lost.lastSeenAt || lost.createdAt).getTime();
  const foundMs = new Date(found.lastSeenAt || found.createdAt).getTime();
  if (Number.isFinite(lostMs) && Number.isFinite(foundMs)) {
    const diffDays = (foundMs - lostMs) / 86400000;
    if (diffDays >= -1 && diffDays <= 3) {
      timeScore = 0.11;
      reasons.push('time_window_close');
    } else if (diffDays >= -2 && diffDays <= 14) {
      timeScore = 0.07;
    } else if (diffDays >= -3 && diffDays <= 30) {
      timeScore = 0.03;
    }
  }
  score += timeScore;

  // Optional perceptual image similarity (OFF by default)
  let imageScore = 0;
  let minHamming = null;
  if (useImageSimilarity && Array.isArray(lost.phashes) && Array.isArray(found.phashes)) {
    for (const h1 of lost.phashes) {
      for (const h2 of found.phashes) {
        if (!h1 || !h2) continue;
        const d = hammingDistanceHex(h1, h2);
        if (minHamming === null || d < minHamming) minHamming = d;
      }
    }
    if (minHamming !== null) {
      if (minHamming <= 10) {
        imageScore = 0.22;
        reasons.push('photo_very_similar');
      } else if (minHamming <= 18) {
        imageScore = 0.12;
        reasons.push('photo_similar');
      } else if (minHamming <= 24) {
        imageScore = 0.04;
      }
    }
  }
  const rawTotal = score + imageScore;
  const normalized = Math.max(0, Math.min(1, useImageSimilarity ? rawTotal / 1.18 : rawTotal));

  return {
    score: Number(normalized.toFixed(3)),
    distanceKm: Number.isFinite(distKm) && distKm < 500 ? Number(distKm.toFixed(2)) : null,
    minHamming,
    reasons,
    components: { sizeScore, colourScore, sexScore, geoScore, timeScore, imageScore },
  };
}

export function findMatchesForPost(db, targetPost, { useImageSimilarity = false, limit = 6, minScore = 0.42 } = {}) {
  if (!['lost', 'found'].includes(targetPost.type)) return [];
  const oppositeType = targetPost.type === 'lost' ? 'found' : 'lost';

  const candidates = db
    .prepare(
      `SELECT * FROM posts
       WHERE type = ? AND species = ? AND status IN ('open','matched') AND moderation_state = 'approved'`
    )
    .all(oppositeType, targetPost.species);

  const phashStmt = db.prepare(`SELECT phash FROM post_photos WHERE post_id = ?`);
  const enrich = (row) => ({
    id: row.id,
    type: row.type,
    species: row.species,
    size: row.size,
    sex: row.sex,
    colours: row.colours,
    markings: row.markings,
    areaId: row.area_id,
    approxLat: row.approx_lat,
    approxLng: row.approx_lng,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    phashes: useImageSimilarity ? phashStmt.all(row.id).map((r) => r.phash).filter(Boolean) : [],
  });

  const target = enrich(targetPost);
  const scored = [];
  for (const row of candidates) {
    const cand = enrich(row);
    const pair = targetPost.type === 'lost'
      ? scoreLostFoundPair(target, cand, { useImageSimilarity })
      : scoreLostFoundPair(cand, target, { useImageSimilarity });

    if (pair.score >= minScore) {
      scored.push({
        candidateId: row.id,
        titleEn: row.title_en,
        titleTa: row.title_ta,
        type: row.type,
        status: row.status,
        areaId: row.area_id,
        areaLabel: row.area_label,
        colours: row.colours,
        lastSeenAt: row.last_seen_at,
        score: pair.score,
        distanceKm: pair.distanceKm,
        reasons: pair.reasons,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
