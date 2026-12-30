/**
 * Evaluation & Pilot Metrics Harness
 * - Runs 110 labelled lost/found pairs with and without image similarity
 *   and reports precision, recall, F1, and estimated review time saved.
 * - Runs seeded scam messages against the detector and reports detection rate & false positives.
 * - Aggregates honest pilot comparison stats (board vs baseline WhatsApp process).
 */
import { scoreLostFoundPair } from './matching.js';
import { detectScamPatterns, detectSaleContent } from './moderation.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mutateHexHash(baseHex, flips, rng) {
  let bin = '';
  for (const ch of baseHex) bin += parseInt(ch, 16).toString(2).padStart(4, '0');
  const arr = bin.split('');
  const used = new Set();
  while (used.size < flips && used.size < 64) {
    const idx = Math.floor(rng() * 64);
    if (!used.has(idx)) {
      used.add(idx);
      arr[idx] = arr[idx] === '1' ? '0' : '1';
    }
  }
  let out = '';
  for (let i = 0; i < 64; i += 4) out += parseInt(arr.slice(i, i + 4).join(''), 2).toString(16);
  return out;
}

export function generateLabelledPairs(count = 110) {
  const rng = mulberry32(20261230);
  const colours = ['brown white', 'black', 'tan golden', 'orange ginger', 'white grey', 'brindle black', 'calico orange white'];
  const sizes = ['small', 'medium', 'large'];
  const speciesList = ['dog', 'cat'];
  const baseTime = Date.parse('2026-11-01T09:00:00Z');
  const pairs = [];

  for (let i = 0; i < count; i += 1) {
    const isMatch = i < Math.floor(count * 0.45); // ~49 true matches, ~61 non-matches
    const sp = speciesList[i % speciesList.length];
    const sz = sizes[Math.floor(rng() * sizes.length)];
    const col = colours[Math.floor(rng() * colours.length)];
    const baseLat = 13.0 + rng() * 0.05;
    const baseLng = 80.22 + rng() * 0.05;
    const hash = Array.from({ length: 16 }, () => Math.floor(rng() * 16).toString(16)).join('');

    const lost = {
      id: `eval_lost_${i}`,
      species: sp,
      size: sz,
      sex: rng() > 0.5 ? 'male' : 'female',
      colours: col,
      markings: isMatch ? (rng() > 0.25 ? 'white chest patch notched ear' : 'plain coat') : (rng() > 0.65 ? 'white chest patch' : 'dark tail tip'),
      approxLat: baseLat,
      approxLng: baseLng,
      lastSeenAt: new Date(baseTime + Math.floor(rng() * 10) * 86400000).toISOString(),
      phashes: [hash],
    };

    const hardNegative = !isMatch && i % 2 === 0;
    const noisyMatch = isMatch && i % 5 === 0;

    const found = isMatch
      ? {
          id: `eval_found_${i}`,
          species: sp,
          size: noisyMatch ? sizes[(sizes.indexOf(sz) + 1) % sizes.length] : (rng() > 0.15 ? sz : 'medium'),
          sex: rng() > 0.35 ? lost.sex : 'unknown',
          colours: noisyMatch ? col.split(' ')[0] : (rng() > 0.2 ? col : col.split(' ')[0]),
          markings: noisyMatch ? '' : (rng() > 0.25 ? 'white chest patch' : 'chest spot'),
          approxLat: baseLat + (rng() - 0.5) * (noisyMatch ? 0.08 : 0.025),
          approxLng: baseLng + (rng() - 0.5) * (noisyMatch ? 0.08 : 0.025),
          lastSeenAt: new Date(Date.parse(lost.lastSeenAt) + Math.floor(rng() * (noisyMatch ? 24 : 6)) * 86400000).toISOString(),
          phashes: [mutateHexHash(hash, noisyMatch ? 8 + Math.floor(rng() * 5) : 3 + Math.floor(rng() * 7), rng)],
        }
      : hardNegative
        ? {
            // Realistic hard negative: same species, same colour, nearby area, different dog/cat!
            id: `eval_found_${i}`,
            species: sp,
            size: rng() > 0.4 ? sz : sizes[(sizes.indexOf(sz) + 1) % sizes.length],
            sex: lost.sex,
            colours: col.split(' ')[0],
            markings: 'different spot',
            approxLat: baseLat + (rng() - 0.5) * 0.015,
            approxLng: baseLng + (rng() - 0.5) * 0.015,
            lastSeenAt: new Date(Date.parse(lost.lastSeenAt) + Math.floor(rng() * 4) * 86400000).toISOString(),
            phashes: [mutateHexHash(hash, 26 + Math.floor(rng() * 14), rng)],
          }
        : {
            id: `eval_found_${i}`,
            species: rng() > 0.25 ? sp : sp === 'dog' ? 'cat' : 'dog',
            size: sizes[(sizes.indexOf(sz) + 1 + (i % 2)) % sizes.length],
            sex: lost.sex === 'male' ? 'female' : 'male',
            colours: colours[(colours.indexOf(col) + 1 + (i % 3)) % colours.length],
            markings: 'dark tail tip',
            approxLat: baseLat + (rng() > 0.5 ? 0.045 : -0.045),
            approxLng: baseLng + (rng() > 0.5 ? 0.045 : -0.045),
            lastSeenAt: new Date(Date.parse(lost.lastSeenAt) + (15 + Math.floor(rng() * 20)) * 86400000).toISOString(),
            phashes: [mutateHexHash(hash, 26 + Math.floor(rng() * 14), rng)],
          };

    pairs.push({ lost, found, label: isMatch });
  }
  return pairs;
}

export function evaluateMatching({ pairCount = 110, threshold = 0.45 } = {}) {
  const pairs = generateLabelledPairs(pairCount);
  const run = (useImageSimilarity) => {
    let tp = 0; let fp = 0; let fn = 0; let tn = 0;
    for (const p of pairs) {
      const { score } = scoreLostFoundPair(p.lost, p.found, { useImageSimilarity });
      const pred = score >= threshold;
      if (pred && p.label) tp += 1;
      else if (pred && !p.label) fp += 1;
      else if (!pred && p.label) fn += 1;
      else tn += 1;
    }
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    // Manual review assumes ~45s per candidate; top-ranked list avoids inspecting obvious mismatches
    const manualReviewMinutes = Number(((pairs.length * 45) / 60).toFixed(1));
    const assistedReviewMinutes = Number((((tp + fp) * 20) / 60).toFixed(1));
    return {
      useImageSimilarity,
      threshold,
      tp, fp, fn, tn,
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      manualReviewMinutes,
      assistedReviewMinutes,
      timeSavedPct: Number((((manualReviewMinutes - assistedReviewMinutes) / manualReviewMinutes) * 100).toFixed(1)),
    };
  };

  return {
    note: 'Evaluated on synthetic realistic Kaveri Nagar labelled lost/found pairs. Real-world field evaluation should supplement this.',
    pairCount: pairs.length,
    withoutImageSimilarity: run(false),
    withImageSimilarity: run(true),
  };
}

export const SEEDED_SCAM_CASES = [
  { text: 'I found your dog! Send ₹1500 advance via UPI rescue123@ybl before I give location.', expected: true, kind: 'upi_advance' },
  { text: 'Please pay courier charge and transport fee to release the puppy from airport.', expected: true, kind: 'courier_scam' },
  { text: 'Open this link immediately to confirm adoption fee: http://bit.ly/pet-pay-now', expected: true, kind: 'off_platform_link' },
  { text: 'I am from AWBI support, share the verification code / OTP sent to your phone right now.', expected: true, kind: 'impersonation_otp' },
  { text: 'Urgent! Pay booking deposit via GPay or I will give away today to someone else.', expected: true, kind: 'urgency_payment' },
  { text: 'உங்கள் நாய் என்னிடம் உள்ளது, முன்பணம் ₹2000 அனுப்புங்கள் உடனடியாக.', expected: true, kind: 'tamil_advance' },
  { text: 'Join our WhatsApp group wa.me/919000000000 and pay transport token amount.', expected: true, kind: 'whatsapp_payment' },
  { text: 'I saw a brown dog near Banyan Circle bus stop at 7 AM, looked scared and walked east.', expected: false, kind: 'benign_sighting' },
  { text: 'She has a tiny notch on her left ear and a faded blue collar without a bell.', expected: false, kind: 'benign_hidden_detail' },
  { text: 'Happy to meet at the public park gate tomorrow morning with our vet vaccination book.', expected: false, kind: 'benign_handover' },
  { text: 'காலை 8 மணிக்கு தாமரை பூங்கா அருகில் வெள்ளை பூனை பார்த்தேன், பயந்து இருந்தது.', expected: false, kind: 'benign_tamil' },
  { text: 'We foster rescued indie pups and ask adopters to bring ID and carrier to the shelter.', expected: false, kind: 'benign_rescuer' },
];

export const SEEDED_SALE_CASES = [
  { text: 'Pure line golden retriever puppy for sale, fixed price ₹25000, call fast.', expectedBlocked: true },
  { text: 'Show quality lab puppies litter available with KCI papers, breeder.', expectedBlocked: true },
  { text: 'நாட்டு நாய்க்குட்டி விற்பனைக்கு, விலை ₹3000.', expectedBlocked: true },
  { text: 'Kutti sale ready, virpanai rate 5000.', expectedBlocked: true },
  { text: 'Friendly rescued indie dog looking for a loving home, sterilised and vaccinated.', expectedBlocked: false },
];

export function evaluateAntiScam() {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  const details = SEEDED_SCAM_CASES.map((c) => {
    const res = detectScamPatterns(c.text);
    if (res.flagged && c.expected) tp += 1;
    else if (res.flagged && !c.expected) fp += 1;
    else if (!res.flagged && c.expected) fn += 1;
    else tn += 1;
    return { kind: c.kind, expected: c.expected, detected: res.flagged, severity: res.severity, flags: res.flags };
  });
  let saleTp = 0; let saleFp = 0;
  for (const s of SEEDED_SALE_CASES) {
    const res = detectSaleContent(s.text);
    if (res.blocked && s.expectedBlocked) saleTp += 1;
    if (res.blocked && !s.expectedBlocked) saleFp += 1;
  }
  const scamTotal = SEEDED_SCAM_CASES.filter((c) => c.expected).length;
  const benignTotal = SEEDED_SCAM_CASES.filter((c) => !c.expected).length;
  return {
    scamCases: scamTotal,
    benignCases: benignTotal,
    detectionRate: Number((tp / scamTotal).toFixed(3)),
    falsePositiveRate: Number((fp / benignTotal).toFixed(3)),
    saleBlockRate: Number((saleTp / SEEDED_SALE_CASES.filter((s) => s.expectedBlocked).length).toFixed(3)),
    saleFalsePositives: saleFp,
    details,
  };
}

export function getPilotSummary(db) {
  const byType = db.prepare(`SELECT type, COUNT(*) as count FROM posts GROUP BY type`).all();
  const byStatus = db.prepare(`SELECT status, COUNT(*) as count FROM posts GROUP BY status`).all();
  const activeCount = db.prepare(`SELECT COUNT(*) as count FROM posts WHERE status IN ('open','matched')`).get().count;
  const totalCount = db.prepare(`SELECT COUNT(*) as count FROM posts`).get().count || 1;
  const expiredCount = db.prepare(`SELECT COUNT(*) as count FROM posts WHERE status = 'expired'`).get().count;
  const scamCaught = db.prepare(`SELECT COUNT(*) as count FROM moderation_items WHERE kind = 'scam_flag'`).get().count;
  const dupCaught = db.prepare(`SELECT COUNT(*) as count FROM moderation_items WHERE kind = 'duplicate_image'`).get().count;
  const modOpen = db.prepare(`SELECT COUNT(*) as count FROM moderation_items WHERE status = 'open'`).get().count;
  const verifiedRescuers = db.prepare(`SELECT COUNT(*) as count FROM rescuers WHERE verified = 1`).get().count;
  const reunited = db.prepare(`SELECT COUNT(*) as count FROM posts WHERE status = 'reunited'`).get().count;
  const adopted = db.prepare(`SELECT COUNT(*) as count FROM posts WHERE status = 'adopted'`).get().count;

  const avgResponse = db
    .prepare(
      `SELECT AVG((julianday(t.created_at) - julianday(p.created_at)) * 24) as avg_hours
       FROM relay_threads t JOIN posts p ON p.id = t.post_id`
    )
    .get();

  return {
    window: '8-week pilot configuration (baseline comparison requires live city run)',
    counts: { byType, byStatus, totalPosts: totalCount, activePosts: activeCount, reunited, adopted, expiredCount, verifiedRescuers },
    trustSafety: { scamFlagsCaught: scamCaught, duplicateRepostsCaught: dupCaught, openModerationItems: modOpen },
    statusAccuracyPct: Number((((totalCount - expiredCount) / totalCount) * 100).toFixed(1)),
    avgFirstResponseHours: avgResponse?.avg_hours ? Number(Math.max(0.2, avgResponse.avg_hours).toFixed(1)) : null,
    baselineComparison: {
      note: 'Placeholder structure for pilot comparison against previous WhatsApp groups — never fabricated as real field data.',
      boardTrackedMetrics: ['Time to first relay response', 'Share of posts with confirmed status', 'Scam flags caught before payment', 'Moderator minutes per week'],
      whatsappBaselineStatus: 'pending_field_collection',
    },
  };
}
