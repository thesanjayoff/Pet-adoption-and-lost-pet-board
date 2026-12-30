import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

/**
 * Single source of truth for application identity.
 * Rename the entire board by editing these constants.
 */
export const APP_CONFIG = {
  APP_NAME: 'Uyir Nanbar',
  APP_NAME_TA: 'உயிர் நண்பர்',
  APP_TAGLINE_EN: 'City pet adoption & lost-and-found board',
  APP_TAGLINE_TA: 'நகர செல்லப்பிராணி தத்தெடுப்பு மற்றும் காணாமல் போனோர் பலகை',
  DEFAULT_CITY_EN: 'Kaveri Nagar (Demo District)',
  DEFAULT_CITY_TA: 'காவேரி நகர் (மாதிரி பகுதி)',
  DEFAULT_CENTER: { lat: 13.0338, lng: 80.2442, zoom: 13 },
  CONTACT_EMAIL: 'privacy@uyirnanbar.local',
  GRIEVANCE_OFFICER_EN: 'Grievance & Privacy Contact (Demo Placeholder)',
  GRIEVANCE_OFFICER_TA: 'புகார் மற்றும் தனியுரிமை தொடர்பாளர் (மாதிரி)',
};

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
export const DB_PATH = path.join(DATA_DIR, 'uyir-nanbar.db');

export const POLICY = {
  POST_EXPIRY_DAYS: {
    lost: 30,
    found: 14,
    adoptable: 45,
    sighting: 7,
    community: 90,
  },
  RENEWAL_DAYS: 21,
  PHOTO_HIDE_AFTER_CLOSE_DAYS: 7,
  MAX_PHOTOS_PER_POST: 5,
  MAX_PHOTO_BYTES: 5 * 1024 * 1024, // 5 MB
  LOCATION_GRID_DEG: 0.0045, // ~500m rounding grid for privacy
  LOST_DEFAULT_RADIUS_M: 1200,
  FOUND_DEFAULT_RADIUS_M: 600,
  COMMUNITY_RADIUS_M: 800,
  RESCUER_RECHECK_DAYS: 180,
  FOLLOWUP_DAYS: [30, 90],
  ALERT_DEFAULT_CAP_PER_DAY: 3,
  ALERT_QUIET_HOURS_DEFAULT: { start: '21:00', end: '07:00' },
  RELAY_RATE_LIMIT_PER_HOUR: 10,
  RELAY_RATE_LIMIT_PER_DAY: 30,
  HARVEST_THRESHOLD_UNIQUE_POSTS_PER_HOUR: 8,
  IMAGE_MATCH_DEFAULT_ENABLED: false,
  AI_ENABLED_DEFAULT: false,
};

export const RUNTIME = {
  PORT: Number(process.env.PORT || 3000),
  NODE_ENV: process.env.NODE_ENV || 'development',
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  MAP_TILE_URL: process.env.MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  MAP_TILE_ATTRIBUTION: process.env.MAP_TILE_ATTRIBUTION || '© OpenStreetMap contributors',
  VOICE_DEFAULT_PROVIDER: process.env.VOICE_DEFAULT_PROVIDER || 'offline',
  BHASHINI_API_URL: process.env.BHASHINI_API_URL || '',
  BHASHINI_API_KEY: process.env.BHASHINI_API_KEY || '',
  SARVAM_API_URL: process.env.SARVAM_API_URL || 'https://api.sarvam.ai/speech-to-text',
  SARVAM_API_KEY: process.env.SARVAM_API_KEY || '',
  AI_ENABLED: process.env.AI_ENABLED === 'true' ? true : POLICY.AI_ENABLED_DEFAULT,
  AI_PROVIDER: process.env.AI_PROVIDER || 'local',
  AI_BASE_URL: process.env.AI_BASE_URL || 'http://127.0.0.1:11434',
  AI_MODEL: process.env.AI_MODEL || 'llama3.2:3b',
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY || '',
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY || '',
  SEED_DEMO_DATA: process.env.SEED_DEMO_DATA !== 'false',
  DEV_SHOW_OTP: process.env.NODE_ENV !== 'production' || process.env.DEV_SHOW_OTP === 'true',
};

function loadOrCreateLocalSecret(filename, bytes = 32) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const keyPath = path.join(DATA_DIR, filename);
  if (fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, 'utf8').trim();
  }
  const generated = crypto.randomBytes(bytes).toString('hex');
  fs.writeFileSync(keyPath, generated, { mode: 0o600 });
  return generated;
}

export function getEncryptionKey() {
  const raw = process.env.APP_ENCRYPTION_KEY || loadOrCreateLocalSecret('.secret-key', 32);
  return crypto.createHash('sha256').update(raw).digest();
}

export function getSessionSecret() {
  return process.env.SESSION_SECRET || loadOrCreateLocalSecret('.session-secret', 32);
}

/**
 * Fictional city areas (Kaveri Nagar) with approximate center coordinates.
 * Using fictional neighborhood names layered cleanly for map display.
 */
export const CITY_AREAS = [
  { id: 'banyan-circle', nameEn: 'Banyan Circle', nameTa: 'ஆலமர வட்டம்', lat: 13.0067, lng: 80.2565 },
  { id: 'lotus-park', nameEn: 'Lotus Park', nameTa: 'தாமரை பூங்கா', lat: 13.0338, lng: 80.2685 },
  { id: 'river-view', nameEn: 'River View', nameTa: 'ஆற்றங்கரை பகுதி', lat: 13.0155, lng: 80.2412 },
  { id: 'temple-road', nameEn: 'Temple Road', nameTa: 'கோயில் தெரு', lat: 13.0418, lng: 80.2341 },
  { id: 'market-square', nameEn: 'Market Square', nameTa: 'சந்தை சதுக்கம்', lat: 13.0252, lng: 80.2238 },
  { id: 'palm-grove', nameEn: 'Palm Grove', nameTa: 'பனைத் தோப்பு', lat: 12.9965, lng: 80.2512 },
  { id: 'lake-side', nameEn: 'Lake Side', nameTa: 'ஏரிக்கரை', lat: 12.9815, lng: 80.2205 },
  { id: 'garden-lane', nameEn: 'Garden Lane', nameTa: 'தோட்டச் சாலை', lat: 13.0525, lng: 80.2505 },
];

export const AREA_BY_ID = Object.fromEntries(CITY_AREAS.map((a) => [a.id, a]));
