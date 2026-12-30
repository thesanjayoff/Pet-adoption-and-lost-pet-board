import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, UPLOADS_DIR, BACKUPS_DIR, DB_PATH } from './config.js';
import { computeAuditHash } from './modules/moderation.js';

let dbInstance = null;

export function getDb(customPath = null) {
  if (customPath) {
    return openAndMigrate(customPath);
  }
  if (!dbInstance) {
    dbInstance = openAndMigrate(DB_PATH);
  }
  return dbInstance;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function openAndMigrate(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone_hash TEXT UNIQUE,
      phone_enc TEXT,
      display_name TEXT NOT NULL DEFAULT 'Community Member',
      role TEXT NOT NULL DEFAULT 'user', -- user | verified_rescuer | moderator | admin
      lang TEXT NOT NULL DEFAULT 'en',
      blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      phone_hash TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rescuers (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE,
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'shelter', -- shelter | rescuer | foster_network
      area_id TEXT NOT NULL,
      accepts TEXT NOT NULL DEFAULT 'dog,cat',
      registration_number TEXT,
      registration_type TEXT,
      references_note TEXT,
      history_note TEXT,
      contact_method TEXT NOT NULL, -- relay | office_hours
      contact_enc TEXT,
      capacity_status TEXT NOT NULL DEFAULT 'open', -- open | limited | full
      capacity_note_en TEXT,
      capacity_note_ta TEXT,
      adoption_process_en TEXT,
      adoption_process_ta TEXT,
      checklist_json TEXT DEFAULT '[]',
      verified INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      recheck_due_at TEXT,
      verification_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL, -- lost | found | adoptable | sighting | community
      status TEXT NOT NULL DEFAULT 'open', -- open | matched | reunited | adopted | closed | expired
      moderation_state TEXT NOT NULL DEFAULT 'approved', -- approved | pending | flagged | removed
      moderation_reason TEXT,
      owner_user_id TEXT,
      anon_token_hash TEXT,
      rescuer_id TEXT,
      title_en TEXT NOT NULL,
      title_ta TEXT,
      description_en TEXT NOT NULL,
      description_ta TEXT,
      species TEXT NOT NULL, -- dog | cat | bird | rabbit | other
      breed_mix TEXT,
      size TEXT, -- small | medium | large
      age_approx TEXT,
      sex TEXT DEFAULT 'unknown', -- male | female | unknown
      colours TEXT,
      markings TEXT,
      collar_tag TEXT DEFAULT 'none', -- yes | no | unknown | none
      collar_note TEXT,
      microchip_status TEXT DEFAULT 'unknown', -- yes | no | unknown
      behaviour TEXT DEFAULT 'friendly', -- friendly | scared | caution
      health_notes TEXT,
      vaccinated INTEGER DEFAULT 0,
      sterilised INTEGER DEFAULT 0,
      vet_doc_ref TEXT,
      cost_note TEXT,
      holder_status TEXT, -- with_finder | at_clinic | at_shelter
      area_id TEXT NOT NULL,
      area_label TEXT,
      approx_lat REAL NOT NULL,
      approx_lng REAL NOT NULL,
      precision_meters INTEGER NOT NULL DEFAULT 500,
      radius_meters INTEGER NOT NULL DEFAULT 1000,
      last_seen_at TEXT NOT NULL,
      contact_enc TEXT,
      hidden_detail_question_en TEXT,
      hidden_detail_question_ta TEXT,
      hidden_detail_enc TEXT,
      last_confirmed_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      closed_at TEXT,
      outcome_note TEXT,
      photos_hidden_at TEXT,
      ai_drafted INTEGER NOT NULL DEFAULT 0,
      voice_provider TEXT,
      search_index TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_posts_type_status ON posts(type, status, moderation_state);
    CREATE INDEX IF NOT EXISTS idx_posts_area ON posts(area_id);
    CREATE INDEX IF NOT EXISTS idx_posts_species ON posts(species);
    CREATE INDEX IF NOT EXISTS idx_posts_expires ON posts(expires_at);

    CREATE TABLE IF NOT EXISTS post_photos (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      url TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      phash TEXT,
      sha256 TEXT,
      metadata_stripped TEXT,
      safety_flags_json TEXT DEFAULT '[]',
      has_graphic_warning INTEGER NOT NULL DEFAULT 0,
      requires_face_blur INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_photos_post ON post_photos(post_id);
    CREATE INDEX IF NOT EXISTS idx_photos_phash ON post_photos(phash);

    CREATE TABLE IF NOT EXISTS post_timeline (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL, -- created | sighting | status_change | matched | renewed | closed | moderated | note
      message_en TEXT NOT NULL,
      message_ta TEXT,
      area_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_timeline_post ON post_timeline(post_id);

    CREATE TABLE IF NOT EXISTS relay_threads (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      claimant_user_id TEXT,
      claimant_token_hash TEXT,
      claimant_label TEXT NOT NULL DEFAULT 'Anonymous neighbour',
      hidden_detail_answer_enc TEXT,
      status TEXT NOT NULL DEFAULT 'pending', -- pending | more_info | approved | declined | blocked
      contact_released INTEGER NOT NULL DEFAULT 0,
      handover_note TEXT,
      scam_severity TEXT NOT NULL DEFAULT 'none',
      scam_flags_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_threads_post ON relay_threads(post_id);

    CREATE TABLE IF NOT EXISTS relay_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES relay_threads(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL, -- claimant | poster | moderator
      sender_user_id TEXT,
      body TEXT NOT NULL,
      scam_severity TEXT NOT NULL DEFAULT 'none',
      scam_flags_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON relay_messages(thread_id);

    CREATE TABLE IF NOT EXISTS moderation_items (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL, -- adoption_review | scam_flag | duplicate_image | user_report | appeal | directory_correction | sale_block | image_safety
      target_type TEXT NOT NULL, -- post | message | thread | directory | rescuer
      target_id TEXT NOT NULL,
      related_id TEXT,
      severity TEXT NOT NULL DEFAULT 'medium', -- low | medium | high
      reason TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'open', -- open | resolved | dismissed | upheld
      resolution_note TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mod_status ON moderation_items(status, kind);

    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY,
      blocker_user_id TEXT NOT NULL,
      blocked_thread_id TEXT,
      blocked_user_id TEXT,
      reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS directory_entries (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL, -- clinic | shelter | helpline | ngo
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      area_id TEXT NOT NULL,
      hours_en TEXT,
      hours_ta TEXT,
      services_json TEXT DEFAULT '[]', -- emergency | sterilisation | vaccination | surgery | boarding | rescue
      contact_display TEXT,
      source_name TEXT NOT NULL,
      source_url TEXT,
      verified_at TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      notes_en TEXT,
      notes_ta TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title_en TEXT NOT NULL,
      title_ta TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      summary_ta TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_ta TEXT NOT NULL,
      category TEXT NOT NULL, -- found | lost | adoption | health | emergency | legal
      source_name TEXT NOT NULL,
      source_url TEXT,
      reviewed_by TEXT NOT NULL,
      reviewed_at TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS community_animals (
      id TEXT PRIMARY KEY,
      post_id TEXT,
      code_name TEXT NOT NULL,
      area_id TEXT NOT NULL,
      approx_lat REAL NOT NULL,
      approx_lng REAL NOT NULL,
      species TEXT NOT NULL DEFAULT 'dog',
      description_en TEXT NOT NULL,
      description_ta TEXT,
      abc_status TEXT NOT NULL DEFAULT 'unknown', -- sterilised | pending | unknown | not_eligible
      arv_status TEXT NOT NULL DEFAULT 'unknown', -- current | due | unknown
      last_vaccinated_at TEXT,
      next_due_at TEXT,
      ear_notched INTEGER NOT NULL DEFAULT 0,
      vet_visits_json TEXT DEFAULT '[]',
      care_notes TEXT,
      feeder_count INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alert_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      label TEXT NOT NULL,
      area_id TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_km REAL NOT NULL DEFAULT 3,
      types_json TEXT DEFAULT '["lost","found"]',
      quiet_start TEXT DEFAULT '21:00',
      quiet_end TEXT DEFAULT '07:00',
      daily_cap INTEGER NOT NULL DEFAULT 3,
      push_endpoint TEXT,
      push_keys_json TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      sent_today INTEGER NOT NULL DEFAULT 0,
      last_sent_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS followups (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      rescuer_id TEXT,
      adopter_user_id TEXT,
      due_day INTEGER NOT NULL, -- 30 | 90
      due_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | completed | opted_out
      adopter_note TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS match_decisions (
      id TEXT PRIMARY KEY,
      lost_post_id TEXT NOT NULL,
      found_post_id TEXT NOT NULL,
      decision TEXT NOT NULL, -- possible | dismissed | confirmed
      score REAL NOT NULL,
      decided_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(lost_post_id, found_post_id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      actor_id TEXT,
      actor_role TEXT,
      target_type TEXT,
      target_id TEXT,
      summary TEXT,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_name TEXT NOT NULL,
      post_type TEXT,
      area_id TEXT,
      duration_ms INTEGER,
      channel TEXT DEFAULT 'board', -- board | whatsapp_baseline
      meta_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL
    );
  `);

  return db;
}

export function appendAudit(db, { action, actorId = 'system', actorRole = 'system', targetType = '', targetId = '', summary = '' }) {
  const prev = db.prepare('SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1').get();
  const prevHash = prev?.entry_hash || 'GENESIS';
  const createdAt = new Date().toISOString();
  const entryHash = computeAuditHash(prevHash, {
    action,
    actorId,
    actorRole,
    targetType,
    targetId,
    summary,
    createdAt,
  });
  db.prepare(
    `INSERT INTO audit_logs (action, actor_id, actor_role, target_type, target_id, summary, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(action, actorId, actorRole, targetType, targetId, summary, prevHash, entryHash, createdAt);
  return entryHash;
}

export function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}
