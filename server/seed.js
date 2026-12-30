/**
 * Fictional Demo Dataset for Kaveri Nagar (காவேரி நகர்)
 * Exact counts required:
 * - 14 lost posts (includes 1 reunited outcome with timeline)
 * - 9 found posts (several align with lost posts for live match suggestions)
 * - 31 adoptable posts (29 approved via 3 verified rescuers, 2 held for moderation)
 * - 3 verified rescuers (with verification dates & registration placeholders)
 * - 1 scam attempt (flagged relay thread in moderation queue)
 * - 1 duplicate repost (identical perceptual image hash flagged in moderation queue)
 * - 2 community animal records (approximate areas only)
 * - Directory entries + 6 bilingual sourced resource pages
 */
import path from 'node:path';
import { CITY_AREAS, AREA_BY_ID, UPLOADS_DIR } from './config.js';
import { encryptField, sha256 } from './modules/crypto.js';
import { roundLocation } from './modules/privacy.js';
import { buildSearchIndex } from './modules/tamil.js';
import { ensureDemoImageFile } from './modules/demo-images.js';
import { appendAudit } from './db.js';
import { hashPhone } from './modules/auth.js';

const COAT_PALETTES = [
  ['#8C5E3C', '#F3EAE0'],
  ['#2E2B29', '#CFC6BC'],
  ['#C98E4B', '#FAF3E7'],
  ['#E0D5C5', '#FFFFFF'],
  ['#B86035', '#F7E7D5'],
  ['#6B6E70', '#E4E6E8'],
  ['#A47A53', '#EFE1CC'],
  ['#4A3B32', '#D8C7B8'],
];

const BG_PALETTES = ['#E9E2D4', '#DCE7E3', '#F0DFD3', '#E3E0EC', '#EAE3CC', '#D7E2E8'];

function daysAgoIso(days, hourOffset = 0) {
  return new Date(Date.now() - days * 86400 * 1000 - hourOffset * 3600 * 1000).toISOString();
}

function daysAheadIso(days) {
  return new Date(Date.now() + days * 86400 * 1000).toISOString();
}

export function seedIfEmpty(db) {
  const existing = db.prepare('SELECT COUNT(*) as c FROM posts').get().c;
  if (existing > 0) return { seeded: false, reason: 'already_populated' };
  return seedAll(db);
}

export function seedAll(db) {
  const nowIso = new Date().toISOString();

  // 1. Seed Demo Users (Admin, Moderator, 3 Verified Rescuers, 2 Residents) — OTP-only login
  const demoUsers = [
    { id: 'usr_demo_admin', phone: '+919000000001', name: 'Kavya (Demo Admin)', role: 'admin', lang: 'en' },
    { id: 'usr_demo_mod', phone: '+919000000002', name: 'Arjun (Demo Moderator)', role: 'moderator', lang: 'ta' },
    { id: 'usr_demo_r1', phone: '+919000000011', name: 'Kaveri Paws Trust', role: 'verified_rescuer', lang: 'en' },
    { id: 'usr_demo_r2', phone: '+919000000012', name: 'Anbu Shelter Care', role: 'verified_rescuer', lang: 'ta' },
    { id: 'usr_demo_r3', phone: '+919000000013', name: 'Lotus Street Foster Network', role: 'verified_rescuer', lang: 'en' },
    { id: 'usr_demo_u1', phone: '+919000000021', name: 'Meena (Demo Owner)', role: 'user', lang: 'ta' },
    { id: 'usr_demo_u2', phone: '+919000000022', name: 'Karthik (Demo Finder)', role: 'user', lang: 'en' },
  ];

  const userStmt = db.prepare(
    `INSERT OR IGNORE INTO users (id, phone_hash, display_name, role, lang, blocked, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
  );
  for (const u of demoUsers) {
    userStmt.run(u.id, hashPhone(u.phone), u.name, u.role, u.lang, daysAgoIso(60), nowIso);
  }

  // 2. Seed 3 Verified Rescuers
  const rescuers = [
    {
      id: 'res_kaveri_paws',
      user_id: 'usr_demo_r1',
      name_en: 'Kaveri Paws Trust (Demo)',
      name_ta: 'காவேரி பாதங்கள் அறக்கட்டளை (மாதிரி)',
      type: 'shelter',
      area_id: 'banyan-circle',
      accepts: 'dog,cat',
      registration_number: 'DEMO-REG-TN-001',
      registration_type: 'Public Charitable Trust (Demo Placeholder)',
      references_note: 'Verified against 2 partner clinics and municipal liaison (demo record).',
      history_note: 'Active foster and ABC post-care team since 2021 (fictional demo history).',
      contact_method: 'relay',
      contact_enc: encryptField('Relay via board • Office hours Mon–Sat 10:00–17:00 • Demo line +91-90000-11001'),
      capacity_status: 'open',
      capacity_note_en: 'Space for 4 vaccinated adult dogs and 6 kittens.',
      capacity_note_ta: '4 தடுப்பூசி போட்ட நாய்கள் மற்றும் 6 பூனைக்குட்டிகளுக்கு இடம் உள்ளது.',
      adoption_process_en: '1. Submit relay inquiry  2. Family chat & ID check  3. Home safety discussion  4. Meet in public/shelter  5. 30 & 90 day check-in.',
      adoption_process_ta: '1. பலகை வழியாக கோரிக்கை  2. குடும்ப உரையாடல்  3. வீட்டு பாதுகாப்பு சரிபார்ப்பு  4. நேரில் சந்திப்பு  5. 30 & 90 நாள் நலம் விசாரிப்பு.',
      checklist: ['Safe balcony/window netting', 'Family agreement', 'Annual rabies vaccine plan', 'Sterilisation commitment', 'Never pay through message links'],
      verified_at: daysAgoIso(45),
      recheck_due_at: daysAheadIso(135),
    },
    {
      id: 'res_anbu_shelter',
      user_id: 'usr_demo_r2',
      name_en: 'Anbu Animal Care (Demo)',
      name_ta: 'அன்பு விலங்கு பராமரிப்பு (மாதிரி)',
      type: 'shelter',
      area_id: 'temple-road',
      accepts: 'dog,cat,bird,rabbit',
      registration_number: 'DEMO-REG-TN-002',
      registration_type: 'Registered Society (Demo Placeholder)',
      references_note: 'Verified via local welfare coalition reference (demo record).',
      history_note: 'Runs injured-animal rescue and vaccination drives across central wards (fictional).',
      contact_method: 'relay',
      contact_enc: encryptField('Relay via board • Shelter desk Tue–Sun 09:30–16:30 • Demo line +91-90000-11002'),
      capacity_status: 'limited',
      capacity_note_en: 'Limited to urgent medical cases and senior adoptions.',
      capacity_note_ta: 'அவசர மருத்துவ வழக்குகள் மற்றும் முதிய விலங்குகளுக்கு மட்டும் இடம்.',
      adoption_process_en: '1. Relay form  2. Vet-record walkthrough  3. Supervised meet  4. Written adoption pledge (no payment handled by app).',
      adoption_process_ta: '1. தொடர்பு படிவம்  2. மருத்துவ பதிவு பார்வை  3. நேரில் சந்திப்பு  4. தத்தெடுப்பு உறுதிமொழி (பணம் செயலி வழியே அல்ல).',
      checklist: ['Indoor sleeping area', 'Nearest vet identified', 'Clean drinking water daily', 'ID collar for dogs', 'Follow-up photo opt-in'],
      verified_at: daysAgoIso(80),
      recheck_due_at: daysAheadIso(100),
    },
    {
      id: 'res_lotus_foster',
      user_id: 'usr_demo_r3',
      name_en: 'Lotus Street Foster Network (Demo)',
      name_ta: 'தாமரை தெரு வளர்ப்பு குழு (மாதிரி)',
      type: 'foster_network',
      area_id: 'lotus-park',
      accepts: 'dog,cat',
      registration_number: 'DEMO-VOL-003',
      registration_type: 'Community Foster Collective (3 references verified)',
      references_note: 'Verified with 3 adopter references and partner vet clinic (demo record).',
      history_note: 'Volunteer foster homes for indie puppies, kittens, and recovering street animals (fictional).',
      contact_method: 'relay',
      contact_enc: encryptField('Relay via board • Volunteer replies within 24 hours • Demo line +91-90000-11003'),
      capacity_status: 'full',
      capacity_note_en: 'Currently full for intake; open for adoptions only.',
      capacity_note_ta: 'புதிய வரவுக்கு தற்போது இடமில்லை; தத்தெடுப்பு மட்டும் திறந்துள்ளது.',
      adoption_process_en: '1. Answer relay questions  2. Video/in-person meet with foster  3. Review vaccination card  4. Safe carrier handover.',
      adoption_process_ta: '1. கேள்விகளுக்கு பதில்  2. வளர்ப்பவருடன் சந்திப்பு  3. தடுப்பூசி அட்டை சரிபார்ப்பு  4. பாதுகாப்பான ஒப்படைப்பு.',
      checklist: ['Secure carrier for travel', 'Commitment to sterilisation', 'Patience during adjustment', 'No chaining or caging'],
      verified_at: daysAgoIso(25),
      recheck_due_at: daysAheadIso(155),
    },
  ];

  const rescuerStmt = db.prepare(
    `INSERT INTO rescuers (
      id, user_id, name_en, name_ta, type, area_id, accepts, registration_number, registration_type,
      references_note, history_note, contact_method, contact_enc, capacity_status, capacity_note_en,
      capacity_note_ta, adoption_process_en, adoption_process_ta, checklist_json, verified,
      verified_at, recheck_due_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
  );
  for (const r of rescuers) {
    rescuerStmt.run(
      r.id, r.user_id, r.name_en, r.name_ta, r.type, r.area_id, r.accepts, r.registration_number,
      r.registration_type, r.references_note, r.history_note, r.contact_method, r.contact_enc,
      r.capacity_status, r.capacity_note_en, r.capacity_note_ta, r.adoption_process_en,
      r.adoption_process_ta, JSON.stringify(r.checklist), r.verified_at, r.recheck_due_at,
      daysAgoIso(90), nowIso
    );
  }

  const insertPost = db.prepare(
    `INSERT INTO posts (
      id, type, status, moderation_state, moderation_reason, owner_user_id, anon_token_hash, rescuer_id,
      title_en, title_ta, description_en, description_ta, species, breed_mix, size, age_approx, sex,
      colours, markings, collar_tag, collar_note, microchip_status, behaviour, health_notes,
      vaccinated, sterilised, vet_doc_ref, cost_note, holder_status, area_id, area_label,
      approx_lat, approx_lng, precision_meters, radius_meters, last_seen_at, contact_enc,
      hidden_detail_question_en, hidden_detail_question_ta, hidden_detail_enc,
      last_confirmed_at, expires_at, closed_at, outcome_note, photos_hidden_at, ai_drafted,
      voice_provider, search_index, is_demo, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, 1, ?, ?
    )`
  );

  const insertPhoto = db.prepare(
    `INSERT INTO post_photos (
      id, post_id, filename, url, mime, bytes, position, phash, sha256, metadata_stripped,
      safety_flags_json, has_graphic_warning, requires_face_blur, created_at
    ) VALUES (?, ?, ?, ?, 'image/png', ?, 0, ?, ?, '[]', ?, ?, 0, ?)`
  );

  const insertTimeline = db.prepare(
    `INSERT INTO post_timeline (id, post_id, event_type, message_en, message_ta, area_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  let imgIdx = 0;
  function attachDemoPhoto(postId, species, coatHex, accentHex, forcedFilename = null, createdAt = nowIso, graphic = false) {
    imgIdx += 1;
    const filename = forcedFilename || `demo-${postId}.png`;
    const bgHex = BG_PALETTES[imgIdx % BG_PALETTES.length];
    const info = ensureDemoImageFile(UPLOADS_DIR, filename, {
      species,
      bgHex,
      coatHex,
      accentHex,
      variant: imgIdx,
    });
    const flags = graphic ? ['graphic_injury_warning'] : [];
    insertPhoto.run(
      `pho_${postId}`,
      postId,
      info.filename,
      `/uploads/${info.filename}`,
      info.bytes,
      info.phash,
      sha256(`${postId}:${info.phash}`),
      JSON.stringify(flags),
      graphic ? 1 : 0,
      createdAt
    );
    return info;
  }

  function addPost(spec) {
    const area = AREA_BY_ID[spec.area_id] || CITY_AREAS[0];
    const jitterLat = area.lat + (((spec.j || 0) % 7) - 3) * 0.0018;
    const jitterLng = area.lng + (((spec.j || 0) % 5) - 2) * 0.0018;
    const rounded = roundLocation(jitterLat, jitterLng, { areaId: area.id });
    const createdAt = spec.created_at || daysAgoIso(spec.days_ago ?? 3);
    const lastSeenAt = spec.last_seen_at || createdAt;
    const searchIndex = buildSearchIndex([
      spec.type, spec.species, spec.breed_mix, spec.colours, spec.markings,
      spec.title_en, spec.title_ta, spec.description_en, spec.description_ta,
      area.nameEn, area.nameTa, spec.size, spec.sex, spec.behaviour,
    ]);

    insertPost.run(
      spec.id, spec.type, spec.status || 'open', spec.moderation_state || 'approved',
      spec.moderation_reason || null, spec.owner_user_id || null, spec.anon_token_hash || null,
      spec.rescuer_id || null, spec.title_en, spec.title_ta, spec.description_en, spec.description_ta,
      spec.species, spec.breed_mix || 'Indian Pariah / Indie', spec.size || 'medium',
      spec.age_approx || '2 yrs', spec.sex || 'unknown', spec.colours, spec.markings || '',
      spec.collar_tag || 'none', spec.collar_note || '', spec.microchip_status || 'unknown',
      spec.behaviour || 'friendly', spec.health_notes || '', spec.vaccinated ? 1 : 0,
      spec.sterilised ? 1 : 0, spec.vet_doc_ref || null, spec.cost_note || null,
      spec.holder_status || null, area.id, `${area.nameEn} / ${area.nameTa}`,
      rounded.approxLat, rounded.approxLng, rounded.precisionMeters,
      spec.radius_meters || (spec.type === 'lost' ? 1200 : spec.type === 'found' ? 600 : 500),
      lastSeenAt, encryptField(spec.contact || 'Relay via board (Demo contact +91-90000-55000)'),
      spec.q_en || null, spec.q_ta || null, spec.secret ? encryptField(spec.secret) : null,
      spec.last_confirmed_at || createdAt, spec.expires_at || daysAheadIso(spec.type === 'found' ? 11 : 25),
      spec.closed_at || null, spec.outcome_note || null, spec.photos_hidden_at || null,
      spec.ai_drafted ? 1 : 0, spec.voice_provider || null, searchIndex, createdAt, nowIso
    );

    insertTimeline.run(
      `tl_init_${spec.id}`, spec.id, 'created',
      `${spec.type.toUpperCase()} post created in ${area.nameEn} (approximate location only).`,
      `${area.nameTa} பகுதியில் ${spec.type} பதிவு உருவாக்கப்பட்டது (தோராயமான இடம் மட்டும்).`,
      area.id, createdAt
    );

    const [coat, accent] = COAT_PALETTES[(spec.j || 0) % COAT_PALETTES.length];
    return attachDemoPhoto(spec.id, spec.species, spec.coat || coat, spec.accent || accent, spec.forcedFile || null, createdAt, spec.graphic || false);
  }

  // 3. Seed 14 LOST posts (13 active/matched + 1 reunited demo story!)
  const lostSpecs = [
    { id: 'post_lost_01', j: 0, owner_user_id: 'usr_demo_u1', area_id: 'banyan-circle', species: 'dog', size: 'medium', sex: 'female', age_approx: '3 yrs', colours: 'brown white', markings: 'white chest patch notched left ear', collar_tag: 'yes', collar_note: 'faded blue cloth collar', microchip_status: 'yes', behaviour: 'scared', days_ago: 2, title_en: 'Lost Indie Dog — Chinnu', title_ta: 'காணவில்லை: சின்னு (நாட்டு நாய்)', description_en: 'Slipped out during evening thunder near Banyan Circle. Very shy — please do not chase; share sighting location through relay.', description_ta: 'மாலை இடியின் போது ஆலமர வட்டம் அருகே ஓடிவிட்டாள். மிகவும் பயந்தவள் — துரத்த வேண்டாம்.', q_en: 'What mark is on her back paw or what word makes her sit?', q_ta: 'அவள் பின்னங்காலில் உள்ள அடையாளம் என்ன?', secret: 'Small crescent scar on right hind paw; responds to "vandu"', voice_provider: 'offline' },
    { id: 'post_lost_02', j: 1, owner_user_id: 'usr_demo_u1', area_id: 'lotus-park', species: 'cat', size: 'small', sex: 'male', age_approx: '1.5 yrs', colours: 'orange ginger white', markings: 'white mittens striped tail', collar_tag: 'no', behaviour: 'scared', days_ago: 3, title_en: 'Lost Ginger Cat — Pattu', title_ta: 'காணவில்லை: பட்டு (ஆரஞ்சு பூனை)', description_en: 'Indoor ginger tabby jumped from balcony near Lotus Park. Usually hides under parked scooters.', description_ta: 'தாமரை பூங்கா அருகே வீட்டை விட்டு வெளியேறிய பூனை. வாகனங்களுக்கு கீழ் ஒளிந்திருக்கலாம்.', q_en: 'Describe the shape of the spot on his nose.', q_ta: 'மூக்கின் மேல் உள்ள புள்ளியின் வடிவம் என்ன?', secret: 'Tiny brown freckle on lower lip left side', coat: '#D97B30', accent: '#FFF8EE' },
    { id: 'post_lost_03', j: 2, area_id: 'river-view', species: 'dog', size: 'large', sex: 'male', age_approx: '5 yrs', colours: 'black', markings: 'white tuft on chin', collar_tag: 'yes', collar_note: 'red nylon collar', behaviour: 'friendly', days_ago: 4, title_en: 'Lost Black Senior Dog — Karuppan', title_ta: 'காணவில்லை: கருப்பன் (கருப்பு நாய்)', description_en: 'Gentle older dog wearing a red collar. Limps slightly after long walks.', description_ta: 'சிவப்பு பட்டை அணிந்த அமைதியான முதிய நாய். நீண்ட தூரம் நடந்தால் லேசாக நொண்டும்.', q_en: 'Which ear has a folded tip?', q_ta: 'எந்தக் காதின் நுனி மடிந்திருக்கும்?', secret: 'Right ear tip folds inward when excited', coat: '#2D2A28', accent: '#E8E3DC' },
    { id: 'post_lost_04', j: 3, area_id: 'temple-road', species: 'bird', size: 'small', sex: 'unknown', age_approx: '1 yr', colours: 'green yellow', markings: 'orange beak tiny blue tail feather', behaviour: 'scared', days_ago: 1, title_en: 'Lost Budgie / Parakeet — Kili', title_ta: 'காணவில்லை: கிளி (பச்சை பறவை)', description_en: 'Flew out of verandah near Temple Road morning hours. Keep water bowls out.', description_ta: 'கோயில் தெரு அருகே காலை நேரத்தில் பறந்துவிட்டது. தண்ணீர் வைக்கவும்.', q_en: 'What small ring or feather pattern does it have?', q_ta: 'அதன் இறக்கையில் உள்ள சிறப்பு அடையாளம் என்ன?', secret: 'Two pale yellow wing bars on left wing', coat: '#4D9C52', accent: '#F2E56B' },
    { id: 'post_lost_05', j: 4, area_id: 'market-square', species: 'dog', size: 'small', sex: 'female', age_approx: '8 mo', colours: 'tan golden', markings: 'black muzzle curled tail', collar_tag: 'no', behaviour: 'friendly', days_ago: 5, title_en: 'Lost Puppy — Sundari', title_ta: 'காணவில்லை: சுந்தரி (நாய்க்குட்டி)', description_en: 'Curious indie puppy wandered away near Market Square vegetable lane.', description_ta: 'சந்தை சதுக்கம் அருகே வழிதவறிச் சென்ற நாய்க்குட்டி.', q_en: 'Which paw has three white toes?', q_ta: 'எந்தக் காலில் மூன்று வெள்ளை விரல்கள் உள்ளன?', secret: 'Front left paw has three white toes' },
    { id: 'post_lost_06', j: 5, area_id: 'palm-grove', species: 'cat', size: 'small', sex: 'female', age_approx: '2 yrs', colours: 'black white', markings: 'tuxedo chest white sock', collar_tag: 'yes', collar_note: 'yellow reflective band', behaviour: 'scared', days_ago: 6, title_en: 'Lost Tuxedo Cat — Minni', title_ta: 'காணவில்லை: மின்னி (கருப்பு வெள்ளை பூனை)', description_en: 'Last seen near Palm Grove bakery street. Shy with strangers.', description_ta: 'பனைத் தோப்பு அருகே கடைசியாகப் பார்க்கப்பட்டது.', q_en: 'Does she have a notch or scar on her tail?', q_ta: 'வாலில் ஏதேனும் வளைவு அல்லது அடையாளம் உள்ளதா?', secret: 'Slight kink near the tip of her tail', coat: '#26282B', accent: '#FFFFFF' },
    { id: 'post_lost_07', j: 6, area_id: 'lake-side', species: 'dog', size: 'medium', sex: 'male', age_approx: '4 yrs', colours: 'white brown', markings: 'brown patch over right eye', collar_tag: 'unknown', behaviour: 'friendly', days_ago: 2, title_en: 'Lost Spotted Dog — Raja', title_ta: 'காணவில்லை: ராஜா (வெள்ளை பழுப்பு நாய்)', description_en: 'Friendly spotted dog missing after fireworks near Lake Side.', description_ta: 'ஏரிக்கரை அருகே பட்டாசு சத்தத்தால் பயந்து ஓடிய நாய்.', q_en: 'Describe the shape of the spot on his back.', q_ta: 'முதுகில் உள்ள புள்ளியின் வடிவம் என்ன?', secret: 'Heart-shaped brown patch near tail base', coat: '#EFE9DE', accent: '#8E5C38' },
    { id: 'post_lost_08', j: 7, area_id: 'garden-lane', species: 'rabbit', size: 'small', sex: 'female', age_approx: '1 yr', colours: 'white grey', markings: 'grey ears dark nose', behaviour: 'scared', days_ago: 1, title_en: 'Lost Rabbit — Muyal', title_ta: 'காணவில்லை: முயல்', description_en: 'Escaped garden enclosure at dusk near Garden Lane. Gentle and quiet.', description_ta: 'தோட்டச் சாலை அருகே மாலையில் தப்பிய முயல்.', q_en: 'Which ear has a small grey spot inside?', q_ta: 'எந்தக் காதின் உட்புறத்தில் புள்ளி உள்ளது?', secret: 'Left inner ear has small silver-grey oval', coat: '#F1F1EF', accent: '#9B9FA3' },
    { id: 'post_lost_09', j: 8, area_id: 'banyan-circle', species: 'dog', size: 'large', sex: 'male', age_approx: '2 yrs', colours: 'golden tan', markings: 'thick tail dark eyes', collar_tag: 'yes', collar_note: 'green woven collar', behaviour: 'friendly', days_ago: 7, title_en: 'Lost Golden Mix — Tiger', title_ta: 'காணவில்லை: டைகர் (தங்க நிற நாய்)', description_en: 'Missing near Banyan Circle bus stand. Very food-motivated.', description_ta: 'ஆலமர வட்டம் பேருந்து நிறுத்தம் அருகே காணவில்லை.', q_en: 'What is written inside the collar seam?', q_ta: 'கழுத்துப் பட்டையின் உட்புறத்தில் என்ன உள்ளது?', secret: 'Stitched initials K.N. inside green webbing', coat: '#C9964B', accent: '#F6E8CA' },
    { id: 'post_lost_10', j: 9, area_id: 'river-view', species: 'cat', size: 'small', sex: 'female', age_approx: '4 yrs', colours: 'calico orange black white', markings: 'orange forehead patch', behaviour: 'scared', days_ago: 8, title_en: 'Lost Calico Cat — Rani', title_ta: 'காணவில்லை: ராணி (பூனை)', description_en: 'Quiet indoor calico missing from River View apartment block.', description_ta: 'ஆற்றங்கரை பகுதியிலிருந்து காணாமல் போன பூனை.', q_en: 'Which front leg is entirely white?', q_ta: 'எந்த முன்னங்கால் முழுமையாக வெள்ளையாக உள்ளது?', secret: 'Front right leg is fully white; left has black band', coat: '#C8783A', accent: '#FAF4EB' },
    { id: 'post_lost_11', j: 10, area_id: 'lotus-park', species: 'dog', size: 'medium', sex: 'female', age_approx: '6 yrs', colours: 'grey black', markings: 'silver muzzle', behaviour: 'caution', days_ago: 9, title_en: 'Lost Grey Dog — Mani', title_ta: 'காணவில்லை: மணி (சாம்பல் நாய்)', description_en: 'Anxious around loud vehicles. Do not corner — contact via relay.', description_ta: 'சத்தத்திற்கு பயப்படும் நாய். பிடிக்க முயற்சிக்க வேண்டாம்.', q_en: 'Name the vet clinic tag colour or scar location.', q_ta: 'உடலில் உள்ள பழைய காயத் தழும்பு எங்கே உள்ளது?', secret: 'Old healed line scar along right shoulder blade', coat: '#6F7375', accent: '#E5E7E8' },
    { id: 'post_lost_12', j: 11, area_id: 'temple-road', species: 'dog', size: 'small', sex: 'male', age_approx: '3 yrs', colours: 'white', markings: 'pink nose curly tail', collar_tag: 'no', behaviour: 'friendly', days_ago: 10, title_en: 'Lost Small White Dog — Kutty', title_ta: 'காணவில்லை: குட்டி (வெள்ளை நாய்)', description_en: 'Small fluffy white dog wandered from Temple Road morning walk.', description_ta: 'கோயில் தெரு காலை நடையின்போது பிரிந்த சிறிய வெள்ளை நாய்.', q_en: 'What habit does he have when offered biscuits?', q_ta: 'பிஸ்கட் கொடுத்தால் அவன் என்ன செய்வான்?', secret: 'Drops biscuit and spins once left before eating', coat: '#F4F1EA', accent: '#FFFFFF' },
    { id: 'post_lost_13', j: 12, area_id: 'market-square', species: 'cat', size: 'small', sex: 'male', age_approx: '6 mo', colours: 'grey striped', markings: 'dark M on forehead', behaviour: 'scared', days_ago: 4, title_en: 'Lost Grey Kitten — Chellakutty', title_ta: 'காணவில்லை: செல்லக்குட்டி (பூனைக்குட்டி)', description_en: 'Tiny striped kitten slipped under gate near Market Square.', description_ta: 'சந்தை சதுக்கம் அருகே கேட்டுக்கு அடியில் சென்ற பூனைக்குட்டி.', q_en: 'Describe the colour of the tip of his tail.', q_ta: 'வால் நுனி என்ன நிறத்தில் இருக்கும்?', secret: 'Jet black tip with two pale rings before it', coat: '#7D8287', accent: '#E6E9EC' },
    // Reunion demo story! (closed 9 days ago -> photos hidden after grace period demo!)
    {
      id: 'post_lost_14', j: 13, owner_user_id: 'usr_demo_u1', status: 'reunited', area_id: 'palm-grove',
      species: 'dog', size: 'medium', sex: 'female', age_approx: '2 yrs', colours: 'brown black', markings: 'black mask white socks',
      collar_tag: 'yes', behaviour: 'friendly', days_ago: 15, closed_at: daysAgoIso(9), photos_hidden_at: daysAgoIso(2),
      outcome_note: 'Reunited at Palm Grove public library gate after owner verified hidden ear-tip mark and vet vaccination card.',
      title_en: 'Reunited: Brown Indie — Kaveri', title_ta: 'மீண்டும் சேர்ந்தார்: காவேரி (நாய்)',
      description_en: 'Happy reunion! Photos are now hidden from public view after the 7-day post-reunion privacy period.',
      description_ta: 'மகிழ்ச்சியான மறுசந்திப்பு! 7 நாள் தனியுரிமை காலத்திற்குப் பிறகு புகைப்படங்கள் மறைக்கப்பட்டுள்ளன.',
      q_en: 'What mark was inside her collar?', q_ta: 'பட்டையின் உள்ளே இருந்த அடையாளம் என்ன?', secret: 'Small brass bell missing clapper',
    },
  ];
  for (const s of lostSpecs) addPost({ ...s, type: 'lost' });

  // Extra reunion timeline events
  insertTimeline.run('tl_reu_1', 'post_lost_14', 'sighting', 'Reported seen near Palm Grove junction.', 'பனைத் தோப்பு சந்திப்பில் பார்க்கப்பட்டது.', 'palm-grove', daysAgoIso(12));
  insertTimeline.run('tl_reu_2', 'post_lost_14', 'matched', 'Matched with a found-dog post in the same ward.', 'அதே பகுதியில் கிடைத்த நாய் பதிவுடன் பொருந்தியது.', 'palm-grove', daysAgoIso(11));
  insertTimeline.run('tl_reu_3', 'post_lost_14', 'closed', 'Reunited with family after vet-record verification at a public place.', 'பொது இடத்தில் மருத்துவ பதிவு சரிபார்ப்பிற்குப் பிறகு குடும்பத்துடன் இணைந்தது.', 'palm-grove', daysAgoIso(9));

  // 4. Seed 9 FOUND posts (first 3 closely match lost_01, lost_02, lost_07!)
  const foundSpecs = [
    { id: 'post_found_01', j: 0, owner_user_id: 'usr_demo_u2', area_id: 'banyan-circle', species: 'dog', size: 'medium', sex: 'female', age_approx: '2-4 yrs', colours: 'brown white', markings: 'white chest patch notched left ear faded blue collar', collar_tag: 'yes', holder_status: 'with_finder', behaviour: 'scared', days_ago: 1, title_en: 'Found Shy Brown-White Dog', title_ta: 'கிடைத்தது: பயந்த பழுப்பு-வெள்ளை நாய்', description_en: 'Sheltered safely near Banyan Circle corner shop after rain. Wearing a worn blue cloth collar. Owner must describe hidden mark via relay.', description_ta: 'மழைக்குப் பிறகு ஆலமர வட்டம் அருகே பாதுகாப்பாக வைக்கப்பட்டுள்ளது.' },
    { id: 'post_found_02', j: 1, owner_user_id: 'usr_demo_u2', area_id: 'lotus-park', species: 'cat', size: 'small', sex: 'unknown', age_approx: '1-2 yrs', colours: 'orange ginger white', markings: 'white mittens striped tail', collar_tag: 'no', holder_status: 'at_clinic', behaviour: 'scared', days_ago: 2, title_en: 'Found Ginger Cat (at Clinic)', title_ta: 'கிடைத்தது: ஆரஞ்சு பூனை (மருத்துவமனையில்)', description_en: 'Safe at demo partner clinic near Lotus Park after hiding under a parked vehicle. No injuries reported.', description_ta: 'தாமரை பூங்கா அருகே பாதுகாப்பாக மருத்துவமனையில் உள்ளது.', coat: '#D97B30', accent: '#FFF8EE' },
    { id: 'post_found_03', j: 6, area_id: 'lake-side', species: 'dog', size: 'medium', sex: 'male', age_approx: '3-5 yrs', colours: 'white brown', markings: 'brown eye patch', collar_tag: 'no', holder_status: 'at_shelter', behaviour: 'friendly', days_ago: 1, title_en: 'Found Friendly White & Brown Dog', title_ta: 'கிடைத்தது: வெள்ளை மற்றும் பழுப்பு நாய்', description_en: 'Brought in safely near Lake Side walking path. Calm and healthy.', description_ta: 'ஏரிக்கரை நடைபாதை அருகே மீட்கப்பட்டது.', coat: '#EFE9DE', accent: '#8E5C38' },
    { id: 'post_found_04', j: 2, area_id: 'river-view', species: 'dog', size: 'large', sex: 'male', age_approx: 'adult', colours: 'black', markings: 'white chin worn red collar', collar_tag: 'yes', holder_status: 'with_finder', behaviour: 'friendly', days_ago: 3, title_en: 'Found Black Dog in Red Collar', title_ta: 'கிடைத்தது: சிவப்பு பட்டை கருப்பு நாய்', description_en: 'Older gentle black dog resting calmly near River View bus shelter.', description_ta: 'ஆற்றங்கரை பேருந்து நிழற்குடை அருகே அமைதியாக இருந்தது.', coat: '#2D2A28', accent: '#E8E3DC' },
    { id: 'post_found_05', j: 14, area_id: 'market-square', species: 'dog', size: 'small', sex: 'female', age_approx: '6 mo', colours: 'cream white', markings: 'light brown ears', collar_tag: 'no', holder_status: 'with_finder', behaviour: 'friendly', days_ago: 2, title_en: 'Found Cream Puppy — Injured Paw (Treated)', title_ta: 'கிடைத்தது: காயமடைந்த சிறிய நாய்க்குட்டி (சிகிச்சையில்)', description_en: 'Photo placed behind a graphic-injury warning while paw bandage heals. Vet first aid given.', description_ta: 'கால் காயத்திற்கு முதலுதவி அளிக்கப்பட்டுள்ளது. படம் எச்சரிக்கைக்குப் பின் உள்ளது.', graphic: true },
    { id: 'post_found_06', j: 15, area_id: 'temple-road', species: 'cat', size: 'small', sex: 'female', age_approx: '1 yr', colours: 'white grey', markings: 'blue eyes pink nose', collar_tag: 'no', holder_status: 'with_finder', behaviour: 'scared', days_ago: 4, title_en: 'Found White-Grey Cat', title_ta: 'கிடைத்தது: வெள்ளை-சாம்பல் பூனை', description_en: 'Found sheltering in apartment stairwell near Temple Road.', description_ta: 'கோயில் தெரு அடுக்குமாடி படிக்கட்டில் கண்டெடுக்கப்பட்டது.', coat: '#E9ECEF', accent: '#9BA2A8' },
    { id: 'post_found_07', j: 16, area_id: 'garden-lane', species: 'bird', size: 'small', sex: 'unknown', age_approx: 'adult', colours: 'green yellow', markings: 'short flight feathers', collar_tag: 'no', holder_status: 'at_shelter', behaviour: 'scared', days_ago: 1, title_en: 'Found Green Parakeet', title_ta: 'கிடைத்தது: பச்சை கிளி', description_en: 'Tame green bird gently recovered in Garden Lane terrace.', description_ta: 'தோட்டச் சாலை மொட்டை மாடியில் கண்டெடுக்கப்பட்டது.', coat: '#4D9C52', accent: '#F2E56B' },
    { id: 'post_found_08', j: 17, area_id: 'palm-grove', species: 'dog', size: 'medium', sex: 'unknown', age_approx: '2 yrs', colours: 'brown brindle', markings: 'short tail', collar_tag: 'no', holder_status: 'with_finder', behaviour: 'friendly', days_ago: 5, title_en: 'Found Brindle Dog Near Park', title_ta: 'கிடைத்தது: கோடுடைய பழுப்பு நாய்', description_en: 'Waiting with feeder near Palm Grove south gate. Eating well.', description_ta: 'பனைத் தோப்பு தெற்கு வாயில் அருகே பாதுகாப்பாக உள்ளது.' },
    // Duplicate repost example! Same forced PNG file as post_found_01 -> identical pHash!
    { id: 'post_found_09', j: 18, area_id: 'banyan-circle', species: 'dog', size: 'medium', sex: 'female', age_approx: '3 yrs', colours: 'brown white', markings: 'white chest patch blue collar', collar_tag: 'yes', holder_status: 'with_finder', behaviour: 'scared', days_ago: 0, forcedFile: 'demo-post_found_01.png', moderation_state: 'flagged', moderation_reason: 'Possible duplicate image repost of post_found_01', title_en: 'Repost: Found Brown-White Dog (Duplicate Review)', title_ta: 'மீண்டும் பதிவு: பழுப்பு-வெள்ளை நாய் (நகல் சரிபார்ப்பு)', description_en: 'Demo duplicate image repost held automatically for moderator confirmation so listings are not duplicated.', description_ta: 'நகல் படம் கண்டறியப்பட்டு மதிப்பீட்டாளர் ஆய்வுக்கு நிறுத்தி வைக்கப்பட்டுள்ளது.' },
  ];
  for (const s of foundSpecs) addPost({ ...s, type: 'found' });

  // 5. Seed 31 ADOPTABLE posts (29 approved via 3 verified rescuers, 2 pending moderation from unverified individuals)
  const adoptNames = [
    ['Nila', 'நிலா', 'dog', 'brown white', 'friendly'], ['Mithra', 'மித்ரா', 'cat', 'orange white', 'friendly'],
    ['Veera', 'வீரா', 'dog', 'black', 'friendly'], ['Kuzhal', 'குழல்', 'cat', 'black white', 'scared'],
    ['Valli', 'வள்ளி', 'dog', 'tan golden', 'friendly'], ['Babu', 'பாபு', 'dog', 'white grey', 'friendly'],
    ['Selvi', 'செல்வி', 'cat', 'calico', 'friendly'], ['Aryan', 'ஆரியன்', 'dog', 'brindle brown', 'friendly'],
    ['Paari', 'பாரி', 'dog', 'black brown', 'friendly'], ['Mullai', 'முல்லை', 'cat', 'white', 'scared'],
    ['Thenu', 'தேனு', 'dog', 'golden', 'friendly'], ['Surya', 'சூர்யா', 'dog', 'orange tan', 'friendly'],
    ['Meera', 'மீரா', 'cat', 'grey striped', 'friendly'], ['Kavi', 'கவி', 'dog', 'brown', 'friendly'],
    ['Thambi', 'தம்பி', 'dog', 'white brown', 'friendly'], ['Iniya', 'இனியா', 'cat', 'tortie black orange', 'friendly'],
    ['Marudham', 'மருதம்', 'dog', 'fawn', 'friendly'], ['Chittu', 'சிட்டு', 'bird', 'green', 'friendly'],
    ['Poovi', 'பூவி', 'rabbit', 'white', 'scared'], ['Ragu', 'ரகு', 'dog', 'black white', 'friendly'],
    ['Kodi', 'கொடி', 'dog', 'tan white', 'friendly'], ['Lakshmi', 'லட்சுமி', 'cat', 'cream orange', 'friendly'],
    ['Oli', 'ஒளி', 'dog', 'white', 'friendly'], ['Nambi', 'நம்பி', 'dog', 'brown black', 'friendly'],
    ['Mayil', 'மயில்', 'cat', 'grey white', 'friendly'], ['Arul', 'அருள்', 'dog', 'golden brown', 'friendly'],
    ['Veni', 'வேணி', 'dog', 'black tan', 'scared'], ['Sengal', 'செங்கல்', 'cat', 'ginger', 'friendly'],
    ['Aadhi', 'ஆதி', 'dog', 'brown white', 'friendly'],
    // Two pending adoption posts from unverified individuals
    ['Pupp (Pending Review)', 'நாய்க்குட்டி (மதிப்பீட்டில்)', 'dog', 'white cream', 'friendly'],
    ['Kitten (Pending Review)', 'பூனைக்குட்டி (மதிப்பீட்டில்)', 'cat', 'grey', 'friendly'],
  ];

  adoptNames.forEach(([nameEn, nameTa, sp, col, beh], i) => {
    const isPending = i >= 29;
    const rescuer = isPending ? null : rescuers[i % 3];
    const areaId = isPending ? CITY_AREAS[(i + 2) % CITY_AREAS.length].id : rescuer.area_id;
    addPost({
      id: `post_adopt_${String(i + 1).padStart(2, '0')}`,
      type: 'adoptable',
      status: 'open',
      moderation_state: isPending ? 'pending' : 'approved',
      moderation_reason: isPending ? 'Adoption post from unverified individual held for moderation' : null,
      owner_user_id: isPending ? 'usr_demo_u2' : rescuer.user_id,
      rescuer_id: isPending ? null : rescuer.id,
      area_id: areaId,
      species: sp,
      breed_mix: sp === 'dog' ? 'Indie / Native Mix' : sp === 'cat' ? 'Domestic Shorthair' : sp === 'bird' ? 'Parakeet' : 'Domestic Rabbit',
      size: sp === 'dog' ? (i % 3 === 0 ? 'large' : i % 2 === 0 ? 'medium' : 'small') : 'small',
      age_approx: i % 4 === 0 ? '6 mo' : i % 3 === 0 ? '1.5 yrs' : i % 5 === 0 ? '4 yrs' : '2 yrs',
      sex: i % 2 === 0 ? 'female' : 'male',
      colours: col,
      markings: i % 3 === 0 ? 'soft coat, playful eyes' : 'gentle temperament, crate trained',
      behaviour: beh,
      vaccinated: !isPending,
      sterilised: !isPending && i % 4 !== 0,
      vet_doc_ref: isPending ? null : `DEMO-VET-${2026}-${100 + i}`,
      cost_note: !isPending && i % 5 === 0 ? 'Plain note: sterilisation receipt of ₹0–₹1500 shared directly with vet; app handles NO payment.' : null,
      health_notes: isPending ? 'Health details awaiting moderator check.' : 'Dewormed, healthy, cleared by partner clinic.',
      days_ago: 1 + (i % 14),
      j: i + 3,
      title_en: isPending ? `Adopt ${nameEn}` : `Adopt ${nameEn} — ${sp === 'dog' ? 'Indie Dog' : sp === 'cat' ? 'Rescued Cat' : sp === 'bird' ? 'Rescued Bird' : 'Rescued Rabbit'}`,
      title_ta: `தத்தெடுப்பு: ${nameTa}`,
      description_en: isPending
        ? 'Individual rehoming post waiting in the moderation queue to confirm no sale/breeder activity.'
        : `${nameEn} is looking for a safe indoor home in Kaveri Nagar. Contact the verified rescuer through the board relay. Never pay adoption fees through message links.`,
      description_ta: isPending
        ? 'மதிப்பீட்டாளர் சோதனைக்காக நிறுத்தி வைக்கப்பட்டுள்ள தனிநபர் தத்தெடுப்பு பதிவு.'
        : `${nameTa} பாதுகாப்பான வீட்டைத் தேடுகிறது. சரிபார்க்கப்பட்ட மீட்புக் குழுவை பலகை வழியாகத் தொடர்பு கொள்ளவும்.`,
    });
  });

  // 6. Seed 1 Scam Attempt (flagged relay thread + message in moderation queue)
  const scamThreadId = 'thr_demo_scam_01';
  db.prepare(
    `INSERT INTO relay_threads (
      id, post_id, claimant_user_id, claimant_token_hash, claimant_label,
      hidden_detail_answer_enc, status, contact_released, scam_severity, scam_flags_json, created_at, updated_at
    ) VALUES (?, 'post_lost_01', 'usr_demo_u2', ?, 'Suspicious Demo Account', ?, 'pending', 0, 'high', ?, ?, ?)`
  ).run(
    scamThreadId,
    sha256('thread:demo-scam-token'),
    encryptField('I will tell mark after you pay advance'),
    JSON.stringify(['payment_request', 'upi_or_wallet', 'off_platform_link', 'urgency_pressure']),
    daysAgoIso(1),
    nowIso
  );
  db.prepare(
    `INSERT INTO relay_messages (id, thread_id, sender_role, body, scam_severity, scam_flags_json, created_at)
     VALUES ('msg_demo_scam_01', ?, 'claimant', ?, 'high', ?, ?)`
  ).run(
    scamThreadId,
    'URGENT: I found your dog! Pay ₹2500 advance via UPI demo-scam@ybl or open http://bit.ly/fake-pet-release immediately before I leave town.',
    JSON.stringify(['payment_request', 'upi_or_wallet', 'off_platform_link', 'urgency_pressure']),
    daysAgoIso(1)
  );

  // Moderation Queue Items
  const insertMod = db.prepare(
    `INSERT INTO moderation_items (id, kind, target_type, target_id, related_id, severity, reason, details_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  );
  insertMod.run(
    'mod_demo_scam_01', 'scam_flag', 'thread', scamThreadId, 'post_lost_01', 'high',
    'Seeded scam demo: UPI payment request, urgency pressure, and shortened off-platform link.',
    JSON.stringify({ flags: ['payment_request', 'upi_or_wallet', 'off_platform_link', 'urgency_pressure'], excerpt: 'URGENT: Pay ₹2500 advance via UPI demo-scam@ybl...' }),
    daysAgoIso(1), nowIso
  );
  insertMod.run(
    'mod_demo_dup_01', 'duplicate_image', 'post', 'post_found_09', 'post_found_01', 'medium',
    'Perceptual hash match (distance 0) with post_found_01 — possible duplicate repost.',
    JSON.stringify({ hammingDistance: 0, matchedPostId: 'post_found_01' }),
    daysAgoIso(0), nowIso
  );
  insertMod.run(
    'mod_demo_adopt_01', 'adoption_review', 'post', 'post_adopt_30', null, 'medium',
    'Adoption listing submitted by unverified individual — verify not a breeder/sale before publishing.',
    JSON.stringify({ note: 'Require ID & anti-sale check' }),
    daysAgoIso(1), nowIso
  );
  insertMod.run(
    'mod_demo_adopt_02', 'adoption_review', 'post', 'post_adopt_31', null, 'medium',
    'Adoption listing submitted by unverified individual — verify not a breeder/sale before publishing.',
    JSON.stringify({ note: 'Require ID & anti-sale check' }),
    daysAgoIso(1), nowIso
  );

  // 7. Seed Community Animal Records (approximate area only — never feeding spots!)
  const commAreas = [
    {
      id: 'com_demo_01',
      code_name: 'KVN-BC-01 ("Brownie / காப்பி")',
      area_id: 'banyan-circle',
      species: 'dog',
      desc_en: 'Friendly tan-and-white community dog cared for by ward feeders. Ear-notched (ABC completed). Approximate ward area only — exact feeding spots are hidden for animal & feeder safety.',
      desc_ta: 'பகுதி ஆர்வலர்களால் பராமரிக்கப்படும் நட்பான சமூக நாய். காது குறி (கருத்தடை முடிந்தது). தோராயமான பகுதி மட்டுமே காட்டப்படும்.',
      abc_status: 'sterilised',
      arv_status: 'current',
      last_vac: daysAgoIso(120).slice(0, 10),
      next_due: daysAheadIso(245).slice(0, 10),
      ear_notched: 1,
      visits: [{ date: daysAgoIso(120).slice(0, 10), note: 'Annual anti-rabies booster completed (demo record).' }],
      notes: 'Calm with pedestrians. Coordinate next booster with local ward team.',
      feeders: 3,
    },
    {
      id: 'com_demo_02',
      code_name: 'KVN-LP-02 ("Blackie / கருப்பி")',
      area_id: 'lotus-park',
      species: 'dog',
      desc_en: 'Older black community dog near Lotus Park ward. Vaccination renewal scheduled soon; neutral ABC/ARV coordination record only.',
      desc_ta: 'தாமரை பூங்கா பகுதியின் சமூக நாய். அடுத்த தடுப்பூசி தேதி திட்டமிடப்பட்டுள்ளது.',
      abc_status: 'pending',
      arv_status: 'due',
      last_vac: daysAgoIso(340).slice(0, 10),
      next_due: daysAheadIso(25).slice(0, 10),
      ear_notched: 0,
      visits: [{ date: daysAgoIso(340).slice(0, 10), note: 'Deworming & initial ARV vaccine recorded (demo).' }],
      notes: 'Follow AWBI ABC Rules 2023: never relocate; sterilise and return to same locality.',
      feeders: 2,
    },
  ];
  const commStmt = db.prepare(
    `INSERT INTO community_animals (
      id, code_name, area_id, approx_lat, approx_lng, species, description_en, description_ta,
      abc_status, arv_status, last_vaccinated_at, next_due_at, ear_notched, vet_visits_json,
      care_notes, feeder_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const c of commAreas) {
    const a = AREA_BY_ID[c.area_id];
    const r = roundLocation(a.lat, a.lng, { areaId: a.id });
    commStmt.run(
      c.id, c.code_name, c.area_id, r.approxLat, r.approxLng, c.species, c.desc_en, c.desc_ta,
      c.abc_status, c.arv_status, c.last_vac, c.next_due, c.ear_notched, JSON.stringify(c.visits),
      c.notes, c.feeders, daysAgoIso(60), nowIso
    );
  }

  // 8. Seed Directory Entries (clearly labelled demo placeholders + official national portals)
  const dirEntries = [
    {
      id: 'dir_01', category: 'clinic', name_en: 'Kaveri Ward Veterinary Clinic (Demo Entry)', name_ta: 'காவேரி கால்நடை மருத்துவமனை (மாதிரி)',
      area_id: 'banyan-circle', hours_en: 'Mon–Sat 08:30–19:30 (Demo hours)', hours_ta: 'திங்கள்–சனி 08:30–19:30 (மாதிரி)',
      services: ['emergency', 'sterilisation', 'vaccination'], contact: 'Demo Placeholder: +91-44-0000-0101',
      source_name: 'Fictional demo entry — replace with vet-verified local clinic before pilot', source_url: '', verified_at: '2026-12-01', is_demo: 1,
    },
    {
      id: 'dir_02', category: 'clinic', name_en: 'River View 24h Animal Care (Demo Entry)', name_ta: 'ஆற்றங்கரை 24 மணி நேர விலங்கு மருத்துவம் (மாதிரி)',
      area_id: 'river-view', hours_en: '24/7 Emergency (Demo)', hours_ta: '24 மணி நேர அவசர சேவை (மாதிரி)',
      services: ['emergency', 'surgery', 'vaccination'], contact: 'Demo Placeholder: +91-44-0000-0102',
      source_name: 'Fictional demo entry — verify directly before relying in emergency', source_url: '', verified_at: '2026-12-01', is_demo: 1,
    },
    {
      id: 'dir_03', category: 'shelter', name_en: 'Kaveri Paws Trust Shelter (Demo)', name_ta: 'காவேரி பாதங்கள் காப்பகம் (மாதிரி)',
      area_id: 'banyan-circle', hours_en: 'Mon–Sat 10:00–17:00', hours_ta: 'திங்கள்–சனி 10:00–17:00',
      services: ['rescue', 'sterilisation', 'adoption'], contact: 'Contact via board relay',
      source_name: 'Demo verified rescuer profile', source_url: '', verified_at: '2026-12-10', is_demo: 1,
    },
    {
      id: 'dir_04', category: 'helpline', name_en: 'Animal Welfare Board of India (Official Portal)', name_ta: 'இந்திய விலங்குகள் நல வாரியம் (அதிகாரப்பூர்வ தளம்)',
      area_id: 'temple-road', hours_en: 'Refer to official portal for current hours', hours_ta: 'தற்போதைய நேரத்திற்கு அதிகாரப்பூர்வ தளத்தைப் பார்க்கவும்',
      services: ['legal_rules', 'abc_guidelines', 'cruelty_reference'], contact: 'awbi.gov.in',
      source_name: 'Animal Welfare Board of India (Ministry of Fisheries, Animal Husbandry & Dairying)', source_url: 'https://awbi.gov.in', verified_at: '2026-12-30', is_demo: 0,
    },
    {
      id: 'dir_05', category: 'helpline', name_en: 'Police Emergency (India National Number)', name_ta: 'காவல் அவசர எண் (இந்தியா)',
      area_id: 'market-square', hours_en: '24/7 Emergency', hours_ta: '24 மணி நேரம்',
      services: ['emergency', 'cruelty_reporting'], contact: 'Dial 112',
      source_name: 'Government of India Emergency Response Support System (ERSS)', source_url: 'https://112.gov.in', verified_at: '2026-12-30', is_demo: 0,
    },
  ];
  const dirStmt = db.prepare(
    `INSERT INTO directory_entries (
      id, category, name_en, name_ta, area_id, hours_en, hours_ta, services_json, contact_display,
      source_name, source_url, verified_at, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const d of dirEntries) {
    dirStmt.run(
      d.id, d.category, d.name_en, d.name_ta, d.area_id, d.hours_en, d.hours_ta,
      JSON.stringify(d.services), d.contact, d.source_name, d.source_url, d.verified_at,
      d.is_demo, nowIso, nowIso
    );
  }

  // 9. Seed 6 Sourced Bilingual Resource Pages (explicitly dated, no invented vet diagnosis!)
  const resources = [
    {
      id: 'res_doc_found', slug: 'found-an-animal', category: 'found', sort_order: 1,
      title_en: 'Found an animal — what to do first',
      title_ta: 'விலங்கு கிடைத்தால் — முதலில் செய்ய வேண்டியவை',
      summary_en: 'Safe, calm steps before moving an animal. Check for collar/injury and consult a licensed vet.',
      summary_ta: 'விலங்கை நகர்த்துவதற்கு முன் பாதுகாப்பான மற்றும் அமைதியான நடவடிக்கைகள்.',
      body_en:
        '1. Prioritize safety: do not chase or corner a frightened or injured animal. Approach calmly or call a local rescue team.\n' +
        '2. Offer clean drinking water only (do not give random medicines or milk to young animals without veterinary guidance).\n' +
        '3. Check for a collar or ID tag without risking a bite. A veterinary clinic can scan for a microchip.\n' +
        '4. Take clear photos from a safe distance (no human faces, no exact house numbers) and post here under Found.\n' +
        '5. Require proof before handover: ask claimants for vet records or hidden identifying details through the board relay. Never ask for or send money.\n' +
        'Note: This is general orientation only — not veterinary diagnosis. See a registered veterinarian for any illness or injury.',
      body_ta:
        '1. பாதுகாப்பிற்கு முன்னுரிமை: பயந்த அல்லது காயமடைந்த விலங்கை துரத்தவோ சுற்றி வளைக்கவோ வேண்டாம்.\n' +
        '2. சுத்தமான குடிநீர் மட்டும் வைக்கவும். கால்நடை மருத்துவர் ஆலோசனை இன்றி மருந்துகளோ பாலோ கொடுக்க வேண்டாம்.\n' +
        '3. கடிக்க வாய்ப்பு இல்லாத நிலையில் கழுத்துப் பட்டை உள்ளதா என்று பார்க்கவும். மருத்துவமனையில் மைக்ரோசிப் ஸ்கேன் செய்யலாம்.\n' +
        '4. பாதுகாப்பான தூரத்திலிருந்து தெளிவான புகைப்படம் எடுத்து "கிடைத்தது" எனப் பதிவிடவும் (நபர் முகம், வீட்டு முகவரி தவிர்க்கவும்).\n' +
        '5. ஒப்படைக்கும் முன் பலகை வழியாக மறைக்கப்பட்ட அடையாள விவரம் அல்லது மருத்துவப் பதிவைக் கேட்கவும். பணம் எதுவும் பெறவோ அனுப்பவோ வேண்டாம்.\n' +
        'குறிப்பு: இது பொதுவான வழிகாட்டுதல் மட்டுமே, மருத்துவ நோயறிதல் அல்ல.',
      source_name: 'AWBI general care guidance (awbi.gov.in) — vet review required before live pilot launch',
      source_url: 'https://awbi.gov.in',
      reviewed_by: 'Pending local veterinarian review (v1 draft)',
      reviewed_at: '2026-12-30',
    },
    {
      id: 'res_doc_lost', slug: 'lost-your-pet-24h', category: 'lost', sort_order: 2,
      title_en: 'Lost your pet — first 24 hours',
      title_ta: 'செல்லப்பிராணி காணவில்லை — முதல் 24 மணி நேரம்',
      summary_en: 'Practical steps inspired by lost-pet recovery networks while protecting yourself from scammers.',
      summary_ta: 'மோசடிக்காரர்களிடம் இருந்து பாதுகாத்துக் கொண்டு தேடுவதற்கான நடைமுறை வழிகள்.',
      body_en:
        '1. Search quietly nearby first: many indoor cats and shy dogs hide within a few hundred metres under vehicles, stairwells, or bushes.\n' +
        '2. Post here immediately with clear face & full-body photos, approximate area, and ONE hidden identifying detail that claimants must describe.\n' +
        '3. Print the QR poster generated from your post and place it at local bus stops, vets, and shops (never print your exact home address or personal phone number if you prefer relay safety).\n' +
        '4. Check Found listings and possible matches every few hours; notify nearby clinics and shelters.\n' +
        '5. Anti-scam warning: NEVER pay a reward, courier fee, or UPI advance to someone claiming to hold your pet. Always meet in a public place with a friend.',
      body_ta:
        '1. முதலில் அருகிலுள்ள இடங்களில் அமைதியாகத் தேடுங்கள்: பூனைகளும் பயந்த நாய்களும் அருகிலேயே ஒளிந்திருக்கும்.\n' +
        '2. தெளிவான புகைப்படம், தோராயமான பகுதி மற்றும் ஒரு மறைக்கப்பட்ட அடையாளக் கேள்வியுடன் உடனே பதிவிடவும்.\n' +
        '3. QR குறியீட்டுடன் கூடிய சுவரொட்டியை அச்சிட்டு அருகிலுள்ள மருத்துவமனைகள், கடைகளில் ஒட்டவும்.\n' +
        '4. "கிடைத்தது" பதிவுகளையும் பொருந்தக்கூடிய பரிந்துரைகளையும் அடிக்கடி சரிபார்க்கவும்.\n' +
        '5. மோசடி எச்சரிக்கை: பணம், முன்பணம் அல்லது கூரியர் கட்டணம் என்று கேட்டால் ஒருபோதும் அனுப்ப வேண்டாம். பொது இடத்தில் நண்பருடன் சந்திக்கவும்.',
      source_name: 'Public lost-pet recovery checklists (observed from PetFBI / Petco Love Lost / PawBoost patterns; original copy)',
      source_url: 'https://petfbi.org',
      reviewed_by: 'Pending welfare partner review (v1 draft)',
      reviewed_at: '2026-12-30',
    },
    {
      id: 'res_doc_adopt', slug: 'responsible-adoption', category: 'adoption', sort_order: 3,
      title_en: 'Responsible adoption checklist',
      title_ta: 'பொறுப்பான தத்தெடுப்பு சரிபார்ப்பு பட்டியல்',
      summary_en: 'Prepare your home, verify vaccination records, and avoid illegal breeders or commercial pet sales.',
      summary_ta: 'வீட்டைத் தயார்படுத்தல், தடுப்பூசி பதிவு சரிபார்ப்பு மற்றும் சட்டவிரோத விற்பனையைத் தவிர்த்தல்.',
      body_en:
        '1. Adopt, do not buy through unverified ads: this board prohibits pet sales, breeders, and commercial promotion.\n' +
        '2. Verify the rescuer profile badge and verification date before meeting.\n' +
        '3. Ask to review vaccination and sterilisation records from a registered veterinarian.\n' +
        '4. Prepare safe living space (balcony/window netting for cats, cool water, shade, regular walks, emergency vet budget).\n' +
        '5. Under the Dog Breeding and Marketing Rules, 2017 and Pet Shop Rules, 2018 (under PCA Act, 1960), commercial breeders and pet shops require State Animal Welfare Board registration. Puppies should not be separated under 8 weeks.\n' +
        '6. Never pay an adoption fee through a link sent inside a message. This app handles no payments.',
      body_ta:
        '1. சரிபார்க்கப்படாத விற்பனை விளம்பரங்களைத் தவிர்க்கவும்: இந்த பலகையில் செல்லப்பிராணி விற்பனை முற்றிலும் தடை.\n' +
        '2. சந்திக்கும் முன் மீட்புக் குழுவின் சரிபார்ப்பு அடையாளத்தையும் தேதியையும் பார்க்கவும்.\n' +
        '3. பதிவுபெற்ற கால்நடை மருத்துவரின் தடுப்பூசி மற்றும் கருத்தடை பதிவுகளைப் பார்வையிடவும்.\n' +
        '4. பாதுகாப்பான சூழலைத் தயார்படுத்தவும் (பூனைகளுக்கு பால்கனி வலை, சுத்தமான நீர், நிழல், மருத்துவச் செலவு திட்டமிடல்).\n' +
        '5. செய்தியில் வரும் இணைப்பு வழியாக எந்தக் கட்டணமும் செலுத்த வேண்டாம்.',
      source_name: 'AWBI / Prevention of Cruelty to Animals (Dog Breeding & Marketing) Rules 2017 & (Pet Shop) Rules 2018',
      source_url: 'https://awbi.gov.in',
      reviewed_by: 'Pending welfare partner review (v1 draft)',
      reviewed_at: '2026-12-30',
    },
    {
      id: 'res_doc_health', slug: 'vaccination-sterilisation', category: 'health', sort_order: 4,
      title_en: 'Vaccination & sterilisation overview',
      title_ta: 'தடுப்பூசி மற்றும் கருத்தடை தகவல்',
      summary_en: 'High-level orientation on Anti-Rabies Vaccination (ARV) and Animal Birth Control (ABC Rules, 2023).',
      summary_ta: 'வெறிநாய்க்கடி தடுப்பூசி (ARV) மற்றும் விலங்கு பிறப்பு கட்டுப்பாட்டு விதிகள் 2023 குறித்த பொதுவான தகவல்.',
      body_en:
        '1. Consult a registered veterinarian for exact vaccination schedules (anti-rabies and core vaccines) for dogs and cats.\n' +
        '2. Under India’s Animal Birth Control (ABC) Rules, 2023, local bodies and AWBI-recognised Animal Welfare Organisations carry out sterilisation and anti-rabies immunisation for community dogs.\n' +
        '3. Community dogs that are sterilised typically receive a small ear-notch while under anaesthesia so they are not caught again.\n' +
        '4. Always keep a dated vaccination card signed/stamped by a veterinarian.\n' +
        'Note: This page does not prescribe medical doses or diagnose illness.',
      body_ta:
        '1. தடுப்பூசி அட்டவணைக்கு பதிவுபெற்ற கால்நடை மருத்துவரை அணுகவும்.\n' +
        '2. விலங்கு பிறப்பு கட்டுப்பாட்டு (ABC) விதிகள் 2023-இன் கீழ் உள்ளாட்சி அமைப்புகளும் AWBI அங்கீகாரம் பெற்ற நிறுவனங்களும் தெரு நாய்களுக்கு கருத்தடை மற்றும் தடுப்பூசி செய்கின்றன.\n' +
        '3. கருத்தடை செய்யப்பட்ட நாய்களுக்கு பொதுவாக காதில் சிறு அடையாளம் (ear-notch) இருக்கும்.\n' +
        'குறிப்பு: இது மருத்துவ நோயறிதல் அல்லது மருந்து பரிந்துரை அல்ல.',
      source_name: 'Animal Birth Control Rules, 2023 (AWBI / Govt. of India)',
      source_url: 'https://awbi.gov.in',
      reviewed_by: 'Pending local veterinarian review (v1 draft)',
      reviewed_at: '2026-12-30',
    },
    {
      id: 'res_doc_emergency', slug: 'injured-animal-emergency', category: 'emergency', sort_order: 5,
      title_en: 'Injured animal & emergency channels',
      title_ta: 'காயமடைந்த விலங்கு மற்றும் அவசர உதவி',
      summary_en: 'When to call a licensed vet or official channel — no invented first-aid treatments.',
      summary_ta: 'கால்நடை மருத்துவர் அல்லது அதிகாரப்பூர்வ உதவியை எப்போது அழைப்பது.',
      body_en:
        '1. Keep yourself and traffic safe first. Use warning hazards or move calmly to the side.\n' +
        '2. Do NOT attempt to give painkillers, human medicines, or home remedies — some common human tablets are toxic to dogs and cats.\n' +
        '3. For active road trauma, severe bleeding, suspected fracture, breathing trouble, or suspected poisoning, contact an emergency veterinary clinic immediately.\n' +
        '4. For suspected cruelty or illegal abuse, document safely without confrontation and contact official channels (Police emergency 112, State Animal Welfare Board / AWBI recognised helpline).\n' +
        '5. Graphic injury photos posted to the board are placed behind a warning screen.',
      body_ta:
        '1. முதலில் உங்கள் மற்றும் போக்குவரத்துப் பாதுகாப்பை உறுதி செய்யவும்.\n' +
        '2. மனிதர்களுக்கான வலி நிவாரணிகளையோ வீட்டு வைத்திய மருந்துகளையோ விலங்குகளுக்கு கொடுக்க வேண்டாம் — பல மருந்துகள் நச்சுத்தன்மையானவை.\n' +
        '3. விபத்து, அதிக ரத்தப்போக்கு, எலும்பு முறிவு அல்லது விஷ சந்தேகம் இருந்தால் உடனடியாக அவசர கால்நடை மருத்துவமனையைத் தொடர்பு கொள்ளவும்.\n' +
        '4. விலங்கு கொடுமை சந்தேகத்தில் வாக்குவாதத்தைத் தவிர்த்து 112 அல்லது அதிகாரப்பூர்வ அமைப்புகளை அணுகவும்.',
      source_name: 'Government of India ERSS (112.gov.in) & AWBI (awbi.gov.in)',
      source_url: 'https://112.gov.in',
      reviewed_by: 'Pending local veterinarian review (v1 draft)',
      reviewed_at: '2026-12-30',
    },
    {
      id: 'res_doc_legal', slug: 'who-to-call-legal-neutrality', category: 'legal', sort_order: 6,
      title_en: 'Legal framework, feeding & neutrality',
      title_ta: 'சட்ட விதிகள், உணவு வழங்குதல் மற்றும் நடுநிலை',
      summary_en: 'Key dated Indian animal welfare rules (informational only — not legal advice) and board neutrality policy.',
      summary_ta: 'முக்கிய விலங்கு நல விதிகள் (தகவல் மட்டுமே — சட்ட ஆலோசனை அல்ல) மற்றும் பலகை நடுநிலை கொள்கை.',
      body_en:
        '1. Prevention of Cruelty to Animals Act, 1960: parent legislation prohibiting unnecessary pain, suffering, or cruelty to animals.\n' +
        '2. Animal Birth Control (ABC) Rules, 2023: mandates humane sterilisation/vaccination of community dogs and prohibits arbitrary relocation — dogs must be returned to the exact locality after recovery.\n' +
        '3. Feeding & RWA coexistence: AWBI advisories encourage designated feeding times/spots that avoid nuisance while discouraging harassment of feeders or animals.\n' +
        '4. Board neutrality: Uyir Nanbar does NOT adjudicate feeding disputes, relocation claims, or bite incidents. For bites, seek immediate medical care and follow official health-department guidance. For disputes, contact your local municipal body or State Animal Welfare Board.\n' +
        '5. Local rules vary by state and municipality. Always verify the current official notification. This summary is NOT legal advice.',
      body_ta:
        '1. விலங்கு வதைத் தடுப்புச் சட்டம், 1960: விலங்குகளுக்குத் தேவையற்ற துன்பம் விளைவிப்பதைத் தடை செய்கிறது.\n' +
        '2. விலங்கு பிறப்பு கட்டுப்பாட்டு (ABC) விதிகள், 2023: தெரு நாய்களுக்கு கருத்தடை/தடுப்பூசி செய்து அதே பகுதிக்குத் திரும்ப விட வேண்டும்; இடமாற்றம் கூடாது.\n' +
        '3. நடுநிலை கொள்கை: உணவு வழங்குதல் தகராறு, இடமாற்றம் அல்லது கடி சம்பவங்களில் இந்த பலகை தீர்ப்பு வழங்காது. மருத்துவ உதவி மற்றும் உள்ளாட்சி / காவல் அமைப்புகளை அணுகவும்.\n' +
        '4. உள்ளூர் விதிகள் மாறுபடலாம். இது சட்ட ஆலோசனை அல்ல.',
      source_name: 'PCA Act 1960 & ABC Rules 2023 (awbi.gov.in) — informational only, not legal advice',
      source_url: 'https://awbi.gov.in',
      reviewed_by: 'Informational reference — requires local legal check for live city policy',
      reviewed_at: '2026-12-30',
    },
  ];
  const resStmt = db.prepare(
    `INSERT INTO resources (
      id, slug, title_en, title_ta, summary_en, summary_ta, body_en, body_ta,
      category, source_name, source_url, reviewed_by, reviewed_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const r of resources) {
    resStmt.run(
      r.id, r.slug, r.title_en, r.title_ta, r.summary_en, r.summary_ta, r.body_en, r.body_ta,
      r.category, r.source_name, r.source_url, r.reviewed_by, r.reviewed_at, r.sort_order
    );
  }

  appendAudit(db, {
    action: 'seed.completed',
    actorId: 'system',
    actorRole: 'system',
    summary: 'Seeded fictional Kaveri Nagar demo data: 14 lost, 9 found, 31 adoptable, 3 verified rescuers, 1 reunion, 1 scam flag, 1 duplicate repost, 2 community animal records.',
  });

  return {
    seeded: true,
    counts: { lost: 14, found: 9, adoptable: 31, rescuers: 3, community: 2, directory: 5, resources: 6 },
  };
}
