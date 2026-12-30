/**
 * Opt-in Area Alerts, Quiet Hours, Frequency Caps & WhatsApp Click-to-Share Links.
 * Zero bulk messaging provider by default.
 */
import { haversineKm } from './mapposts.js';
import { postLiveUrl } from './poster.js';

export function isWithinQuietHours(quietStart = '21:00', quietEnd = '07:00', date = new Date()) {
  const toMin = (hhmm) => {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const nowMin = date.getHours() * 60 + date.getMinutes();
  const s = toMin(quietStart);
  const e = toMin(quietEnd);
  if (s === e) return false;
  if (s < e) return nowMin >= s && nowMin < e;
  return nowMin >= s || nowMin < e;
}

export function matchingAlertSubscriptions(db, post, nowDate = new Date()) {
  const subs = db.prepare('SELECT * FROM alert_subscriptions WHERE active = 1').all();
  const today = nowDate.toISOString().slice(0, 10);
  const matched = [];
  for (const sub of subs) {
    const types = JSON.parse(sub.types_json || '["lost","found"]');
    if (!types.includes(post.type)) continue;
    const dist = haversineKm(sub.lat, sub.lng, post.approx_lat, post.approx_lng);
    if (dist > sub.radius_km) continue;
    if (isWithinQuietHours(sub.quiet_start, sub.quiet_end, nowDate)) continue;
    const sentCount = sub.last_sent_date === today ? sub.sent_today : 0;
    if (sentCount >= sub.daily_cap) continue;
    matched.push({ ...sub, distanceKm: Number(dist.toFixed(2)) });
  }
  return matched;
}

export function buildWhatsAppShareLink(post, lang = 'en') {
  const url = postLiveUrl(post.id);
  const lastUpdated = String(post.last_confirmed_at || post.updated_at).slice(0, 10);
  const text =
    lang === 'ta'
      ? `[${post.status.toUpperCase()}] ${post.title_ta || post.title_en}\nபகுதி: ${post.area_label || post.area_id}\nகடைசியாக உறுதிப்படுத்தியது: ${lastUpdated}\nநேரடி இணைப்பு (பணம் செலுத்த வேண்டாம்): ${url}`
      : `[${post.type.toUpperCase()} • ${post.status.toUpperCase()}] ${post.title_en}\nApprox area: ${post.area_label || post.area_id}\nLast confirmed: ${lastUpdated}\nCheck live status (do not pay anyone): ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
