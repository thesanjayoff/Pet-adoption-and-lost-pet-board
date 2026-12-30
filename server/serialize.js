/**
 * Public-safe serializers that guarantee contact details and hidden identifying
 * details are NEVER returned on public endpoints.
 */
export function serializePostPublic(db, row, { includeTimeline = false } = {}) {
  const photosRaw = db
    .prepare(
      `SELECT id, url, mime, bytes, position, has_graphic_warning, requires_face_blur, safety_flags_json, metadata_stripped
       FROM post_photos WHERE post_id = ? ORDER BY position ASC`
    )
    .all(row.id);

  const photosHidden = Boolean(row.photos_hidden_at);
  const photos = photosHidden
    ? []
    : photosRaw.map((p) => ({
        id: p.id,
        url: p.url,
        mime: p.mime,
        hasGraphicWarning: p.has_graphic_warning === 1,
        requiresFaceBlur: p.requires_face_blur === 1,
        safetyFlags: JSON.parse(p.safety_flags_json || '[]'),
        metadataStripped: true,
      }));

  let rescuer = null;
  if (row.rescuer_id) {
    const r = db
      .prepare(
        `SELECT id, name_en, name_ta, type, area_id, verified, verified_at, capacity_status
         FROM rescuers WHERE id = ?`
      )
      .get(row.rescuer_id);
    if (r) {
      rescuer = {
        id: r.id,
        nameEn: r.name_en,
        nameTa: r.name_ta,
        type: r.type,
        areaId: r.area_id,
        verified: r.verified === 1,
        verifiedAt: r.verified_at,
        capacityStatus: r.capacity_status,
      };
    }
  }

  const out = {
    id: row.id,
    type: row.type,
    status: row.status,
    moderationState: row.moderation_state,
    titleEn: row.title_en,
    titleTa: row.title_ta || row.title_en,
    descriptionEn: row.description_en,
    descriptionTa: row.description_ta || row.description_en,
    species: row.species,
    breedMix: row.breed_mix || '',
    size: row.size || '',
    ageApprox: row.age_approx || '',
    sex: row.sex || 'unknown',
    colours: row.colours || '',
    markings: row.markings || '',
    collarTag: row.collar_tag || 'none',
    collarNote: row.collar_note || '',
    microchipStatus: row.microchip_status || 'unknown',
    behaviour: row.behaviour || 'friendly',
    healthNotes: row.health_notes || '',
    vaccinated: row.vaccinated === 1,
    sterilised: row.sterilised === 1,
    vetDocRef: row.vet_doc_ref || null,
    costNote: row.cost_note || null,
    holderStatus: row.holder_status || null,
    areaId: row.area_id,
    areaLabel: row.area_label || row.area_id,
    approxLat: row.approx_lat,
    approxLng: row.approx_lng,
    precisionMeters: row.precision_meters,
    radiusMeters: row.radius_meters,
    lastSeenAt: row.last_seen_at,
    hasHiddenDetailQuestion: Boolean(row.hidden_detail_question_en),
    hiddenDetailQuestionEn: row.hidden_detail_question_en || null,
    hiddenDetailQuestionTa: row.hidden_detail_question_ta || row.hidden_detail_question_en || null,
    // NEVER include contact_enc, hidden_detail_enc, anon_token_hash, or owner phone!
    lastConfirmedAt: row.last_confirmed_at,
    expiresAt: row.expires_at,
    closedAt: row.closed_at,
    outcomeNote: row.outcome_note || null,
    photosHidden,
    photosHiddenAt: row.photos_hidden_at || null,
    photos,
    rescuer,
    aiDrafted: row.ai_drafted === 1,
    voiceProvider: row.voice_provider || null,
    isDemo: row.is_demo === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (includeTimeline) {
    out.timeline = db
      .prepare(
        `SELECT id, event_type, message_en, message_ta, area_id, created_at
         FROM post_timeline WHERE post_id = ? ORDER BY created_at DESC`
      )
      .all(row.id)
      .map((t) => ({
        id: t.id,
        eventType: t.event_type,
        messageEn: t.message_en,
        messageTa: t.message_ta || t.message_en,
        areaId: t.area_id,
        createdAt: t.created_at,
      }));
  }

  return out;
}

export function serializeRescuer(db, r) {
  const activePosts = db
    .prepare(
      `SELECT COUNT(*) as c FROM posts WHERE rescuer_id = ? AND type = 'adoptable' AND status = 'open' AND moderation_state = 'approved'`
    )
    .get(r.id).c;
  return {
    id: r.id,
    nameEn: r.name_en,
    nameTa: r.name_ta,
    type: r.type,
    areaId: r.area_id,
    accepts: String(r.accepts || '').split(',').filter(Boolean),
    registrationNumber: r.registration_number || '',
    registrationType: r.registration_type || '',
    contactMethod: r.contact_method,
    capacityStatus: r.capacity_status,
    capacityNoteEn: r.capacity_note_en || '',
    capacityNoteTa: r.capacity_note_ta || '',
    adoptionProcessEn: r.adoption_process_en || '',
    adoptionProcessTa: r.adoption_process_ta || '',
    checklist: JSON.parse(r.checklist_json || '[]'),
    verified: r.verified === 1,
    verifiedAt: r.verified_at,
    recheckDueAt: r.recheck_due_at,
    activeAdoptableCount: activePosts,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
