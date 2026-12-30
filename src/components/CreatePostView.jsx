import React, { useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Camera, CheckCircle2 } from 'lucide-react';
import StandingWarning from './StandingWarning.jsx';
import { apiFetch, saveAnonPostToken } from '../lib/api.js';

export default function CreatePostView({ config, user, lang, t, onCreated }) {
  const [type, setType] = useState('lost');
  const [species, setSpecies] = useState('dog');
  const [breedMix, setBreedMix] = useState('');
  const [size, setSize] = useState('medium');
  const [ageApprox, setAgeApprox] = useState('');
  const [sex, setSex] = useState('unknown');
  const [colours, setColours] = useState('');
  const [markings, setMarkings] = useState('');
  const [collarTag, setCollarTag] = useState('no');
  const [collarNote, setCollarNote] = useState('');
  const [microchipStatus, setMicrochipStatus] = useState('unknown');
  const [behaviour, setBehaviour] = useState('friendly');
  const [holderStatus, setHolderStatus] = useState('with_finder');
  const [areaId, setAreaId] = useState(config?.areas?.[0]?.id || 'banyan-circle');
  const [radiusMeters, setRadiusMeters] = useState(1200);
  const [titleEn, setTitleEn] = useState('');
  const [titleTa, setTitleTa] = useState('');
  const [descEn, setDescEn] = useState('');
  const [descTa, setDescTa] = useState('');
  const [contact, setContact] = useState('');
  const [hiddenQEn, setHiddenQEn] = useState('');
  const [hiddenSecret, setHiddenSecret] = useState('');
  const [vaccinated, setVaccinated] = useState(false);
  const [sterilised, setSterilised] = useState(false);
  const [costNote, setCostNote] = useState('');
  const [pledge, setPledge] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [aiDrafted, setAiDrafted] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdInfo, setCreatedInfo] = useState(null);

  // Voice description state (always shows a CONFIRM screen!)
  const [voiceProvider, setVoiceProvider] = useState('offline');
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceRaw, setVoiceRaw] = useState('');
  const [voiceConfirm, setVoiceConfirm] = useState(null);
  const recRef = useRef(null);

  function startSpeech() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError(lang === 'ta'
        ? 'இந்த உலாவியில் நேரடி குரல் அறிதல் இல்லை. கீழே தட்டச்சு செய்து வரைவை உறுதிப்படுத்தவும்.'
        : 'Browser speech recognition is unavailable on this device. Type notes below and prepare draft.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = lang === 'ta' ? 'ta-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      setVoiceRaw((prev) => `${prev} ${text}`.trim());
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    recRef.current = rec;
    setVoiceListening(true);
    rec.start();
  }

  function stopSpeech() {
    recRef.current?.stop();
    setVoiceListening(false);
  }

  async function prepareVoiceDraft() {
    setError('');
    try {
      const res = await apiFetch('/api/voice/transcribe', {
        method: 'POST',
        body: { provider: voiceProvider, lang, fallbackText: voiceRaw },
      });
      setVoiceConfirm(res);
    } catch (err) {
      setError(err.message);
    }
  }

  function confirmVoiceDraft() {
    if (!voiceConfirm) return;
    if (lang === 'ta') {
      setDescTa((p) => `${p} ${voiceConfirm.transcript}`.trim());
    } else {
      setDescEn((p) => `${p} ${voiceConfirm.transcript}`.trim());
    }
    setVoiceConfirm(null);
    setVoiceRaw('');
  }

  async function handleAiDraft() {
    setError('');
    const area = config?.areas?.find((a) => a.id === areaId);
    try {
      const res = await apiFetch('/api/ai/draft-description', {
        method: 'POST',
        body: {
          notes: `${descEn} ${descTa}`.trim(),
          fields: { type, species, breedMix, size, colours, markings, areaLabel: area?.nameEn || areaId, behaviour },
        },
      });
      setAiResult(res);
      setDescEn(res.draftEn);
      if (!descTa) setDescTa(res.draftTa);
      setAiDrafted(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!pledge) {
      setError('Please confirm this is not a pet sale or commercial listing.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('type', type);
      fd.append('species', species);
      fd.append('breedMix', breedMix);
      fd.append('size', size);
      fd.append('ageApprox', ageApprox);
      fd.append('sex', sex);
      fd.append('colours', colours);
      fd.append('markings', markings);
      fd.append('collarTag', collarTag);
      fd.append('collarNote', collarNote);
      fd.append('microchipStatus', microchipStatus);
      fd.append('behaviour', behaviour);
      if (type === 'found') fd.append('holderStatus', holderStatus);
      fd.append('areaId', areaId);
      fd.append('radiusMeters', String(radiusMeters));
      fd.append('titleEn', titleEn);
      fd.append('titleTa', titleTa);
      fd.append('descriptionEn', descEn);
      fd.append('descriptionTa', descTa);
      fd.append('contact', contact);
      if (type === 'lost') {
        fd.append('hiddenDetailQuestionEn', hiddenQEn);
        fd.append('hiddenDetail', hiddenSecret);
      }
      fd.append('vaccinated', String(vaccinated));
      fd.append('sterilised', String(sterilised));
      if (costNote) fd.append('costNote', costNote);
      fd.append('aiDrafted', String(aiDrafted));
      fd.append('voiceProvider', voiceProvider);
      fd.append('lang', lang);
      for (const file of photos.slice(0, 5)) fd.append('photos', file);

      const res = await apiFetch('/api/posts', { method: 'POST', body: fd });
      if (res.anonPostToken) {
        saveAnonPostToken(res.post.id, res.anonPostToken);
      }
      setCreatedInfo(res);
      onCreated?.(res.post);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (createdInfo) {
    return (
      <div className="panel">
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--primary)' }}>
          <CheckCircle2 size={24} /> {t.create.successTitle}
        </h2>
        <p>
          <strong>{createdInfo.post.titleEn}</strong> — Status: {createdInfo.post.status} / Moderation: {createdInfo.moderationState}
        </p>
        {createdInfo.moderationReason && (
          <div className="warning-strip"><div>{createdInfo.moderationReason}</div></div>
        )}
        {createdInfo.anonPostToken && (
          <div className="info-banner" style={{ flexDirection: 'column' }}>
            <strong>{t.create.saveTokenNotice}</strong>
            <code style={{ wordBreak: 'break-all' }}>{createdInfo.anonPostToken}</code>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn btn-primary" onClick={() => setCreatedInfo(null)}>Create another</button>
          <a className="btn btn-secondary" href={createdInfo.whatsappShareUrl} target="_blank" rel="noreferrer">{t.post.whatsappBtn}</a>
        </div>
      </div>
    );
  }

  return (
    <div>
      <StandingWarning t={t} />
      <div className="panel">
        <h2>{t.create.title}</h2>
        <p className="field-hint" style={{ marginTop: 0 }}>{t.create.subtitle}</p>
        {error && <div className="offline-banner" role="alert">{error}</div>}

        <form onSubmit={handleSubmit}>
          {/* Type chips */}
          <div className="field">
            <label>{t.create.type}</label>
            <div className="chip-row">
              {['lost', 'found', 'adoptable', 'sighting'].map((tp) => (
                <button key={tp} type="button" className={`chip ${tp} ${type === tp ? 'active' : ''}`} onClick={() => setType(tp)}>
                  {t.filters[tp]}
                </button>
              ))}
            </div>
            {type === 'adoptable' && user?.role !== 'verified_rescuer' && (
              <span className="field-hint">
                {lang === 'ta'
                  ? 'சரிபார்க்கப்படாத தனிநபர் தத்தெடுப்புப் பதிவுகள் மதிப்பீட்டாளர் ஆய்வுக்குப் பிறகே வெளியிடப்படும்.'
                  : 'Adoption posts from unverified individuals are held for moderator review before going live.'}
              </span>
            )}
          </div>

          {/* Photo-first input */}
          <div className="field">
            <label><Camera size={15} style={{ verticalAlign: 'middle' }} /> {t.create.photos}</label>
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setPhotos(Array.from(e.target.files || []).slice(0, 5))} />
            {photos.length > 0 && <span className="field-hint">{photos.length} photo(s) selected — EXIF/GPS stripped on server before saving.</span>}
          </div>

          <div className="form-grid">
            <div className="field">
              <label>{t.create.species}</label>
              <select value={species} onChange={(e) => setSpecies(e.target.value)}>
                {['dog', 'cat', 'bird', 'rabbit', 'other'].map((s) => <option key={s} value={s}>{t.filters[s]}</option>)}
              </select>
            </div>
            <div className="field">
              <label>{t.create.size}</label>
              <select value={size} onChange={(e) => setSize(e.target.value)}>
                <option value="small">{t.create.small}</option>
                <option value="medium">{t.create.medium}</option>
                <option value="large">{t.create.large}</option>
              </select>
            </div>
            <div className="field">
              <label>{t.create.sex}</label>
              <select value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="unknown">{t.create.unknown}</option>
                <option value="male">{t.create.male}</option>
                <option value="female">{t.create.female}</option>
              </select>
            </div>
            <div className="field">
              <label>{t.create.age}</label>
              <input value={ageApprox} onChange={(e) => setAgeApprox(e.target.value)} placeholder="e.g. 2 yrs / 6 mo" />
            </div>
            <div className="field">
              <label>{t.create.breedMix}</label>
              <input value={breedMix} onChange={(e) => setBreedMix(e.target.value)} placeholder="Indie / mix" />
            </div>
            <div className="field">
              <label>{t.create.colours}</label>
              <input value={colours} onChange={(e) => setColours(e.target.value)} placeholder="brown white / பழுப்பு வெள்ளை" required />
            </div>
            <div className="field">
              <label>{t.create.markings}</label>
              <input value={markings} onChange={(e) => setMarkings(e.target.value)} placeholder="chest patch, ear notch" />
            </div>
            <div className="field">
              <label>{t.create.behaviour}</label>
              <select value={behaviour} onChange={(e) => setBehaviour(e.target.value)}>
                <option value="friendly">{t.create.friendly}</option>
                <option value="scared">{t.create.scared}</option>
                <option value="caution">{t.create.caution}</option>
              </select>
            </div>
            <div className="field">
              <label>{t.create.collarTag}</label>
              <select value={collarTag} onChange={(e) => setCollarTag(e.target.value)}>
                <option value="no">No</option>
                <option value="yes">Yes</option>
                <option value="unknown">Unknown</option>
              </select>
            </div>
            <div className="field">
              <label>{t.create.microchip}</label>
              <select value={microchipStatus} onChange={(e) => setMicrochipStatus(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="yes">Yes (number held back)</option>
                <option value="no">No</option>
              </select>
            </div>
            {type === 'found' && (
              <div className="field">
                <label>{t.create.holderStatus}</label>
                <select value={holderStatus} onChange={(e) => setHolderStatus(e.target.value)}>
                  <option value="with_finder">{t.create.with_finder}</option>
                  <option value="at_clinic">{t.create.at_clinic}</option>
                  <option value="at_shelter">{t.create.at_shelter}</option>
                </select>
              </div>
            )}
            <div className="field">
              <label>{t.create.area}</label>
              <select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                {(config?.areas || []).map((a) => (
                  <option key={a.id} value={a.id}>{lang === 'ta' ? `${a.nameTa} (${a.nameEn})` : `${a.nameEn} (${a.nameTa})`}</option>
                ))}
              </select>
            </div>
            {type === 'lost' && (
              <div className="field">
                <label>{t.create.radius}</label>
                <input type="number" min={300} max={5000} step={100} value={radiusMeters} onChange={(e) => setRadiusMeters(e.target.value)} />
              </div>
            )}
          </div>

          {/* Voice Description Input */}
          <div className="panel" style={{ background: 'var(--surface-muted)', marginTop: 8 }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 0 }}>
              <Mic size={17} /> {t.create.voiceTitle}
            </h3>
            <div className="form-grid">
              <div className="field">
                <label>{t.create.voiceProvider}</label>
                <select value={voiceProvider} onChange={(e) => setVoiceProvider(e.target.value)}>
                  {(config?.voiceProviders || []).map((vp) => (
                    <option key={vp.id} value={vp.id}>
                      {lang === 'ta' ? vp.nameTa : vp.nameEn} {vp.configured ? '' : '(fallback)'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              {!voiceListening ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={startSpeech}><Mic size={14} /> {t.create.voiceStart}</button>
              ) : (
                <button type="button" className="btn btn-lost btn-sm" onClick={stopSpeech}><MicOff size={14} /> {t.create.voiceStop}</button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={prepareVoiceDraft} disabled={!voiceRaw.trim()}>
                {t.create.voiceProcess}
              </button>
            </div>
            <textarea
              value={voiceRaw}
              onChange={(e) => setVoiceRaw(e.target.value)}
              placeholder={lang === 'ta' ? 'குரல் உரை இங்கே தோன்றும் (அல்லது கைமுறையாக எழுதுங்கள்)...' : 'Spoken transcript appears here (or type notes manually)...'}
              style={{ width: '100%', minHeight: 64, padding: 8, borderRadius: 8, border: '1px solid var(--border)' }}
            />
            {voiceConfirm && (
              <div className="panel" style={{ marginTop: 8, borderColor: 'var(--primary)' }}>
                <strong>{t.create.voiceConfirmTitle}</strong>
                {voiceConfirm.warningEn && <p className="field-hint">{lang === 'ta' ? voiceConfirm.warningTa : voiceConfirm.warningEn}</p>}
                <textarea
                  value={voiceConfirm.transcript}
                  onChange={(e) => setVoiceConfirm((p) => ({ ...p, transcript: e.target.value }))}
                  style={{ width: '100%', minHeight: 64, padding: 8, borderRadius: 8, border: '1px solid var(--border)', margin: '6px 0' }}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={confirmVoiceDraft}>{t.create.voiceConfirmBtn}</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVoiceConfirm(null)}>{t.create.voiceCancelBtn}</button>
                </div>
              </div>
            )}
          </div>

          <div className="form-grid">
            <div className="field">
              <label>{t.create.titleEn}</label>
              <input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} placeholder="e.g. Lost brown dog near Banyan Circle" required />
            </div>
            <div className="field">
              <label>{t.create.titleTa}</label>
              <input value={titleTa} onChange={(e) => setTitleTa(e.target.value)} placeholder="உதா: காணவில்லை பழுப்பு நாய்" />
            </div>
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <label>{t.create.descEn}</label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAiDraft}>
                <Sparkles size={14} /> {t.create.aiBtn}
              </button>
            </div>
            <textarea value={descEn} onChange={(e) => setDescEn(e.target.value)} required={descTa.length < 6} />
          </div>

          {aiResult && (
            <details className="panel" style={{ background: 'var(--surface-muted)', padding: 10 }}>
              <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 700 }}>
                {lang === 'ta' ? aiResult.labelTa : aiResult.label} — {t.create.aiShowPayload}
              </summary>
              <pre className="code-box">{JSON.stringify(aiResult.payloadSent, null, 2)}</pre>
            </details>
          )}

          <div className="field">
            <label>{t.create.descTa}</label>
            <textarea value={descTa} onChange={(e) => setDescTa(e.target.value)} />
          </div>

          <div className="field">
            <label>{t.create.contactPrivate}</label>
            <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Phone or email (encrypted; shared ONLY after you approve a message)" required />
          </div>

          {type === 'lost' && (
            <div className="panel" style={{ background: 'var(--warn-bg)', borderColor: 'var(--warn-border)' }}>
              <div className="field">
                <label>{t.create.hiddenQ}</label>
                <input value={hiddenQEn} onChange={(e) => setHiddenQEn(e.target.value)} placeholder="e.g. What mark is on the right hind paw or inside the collar?" required />
              </div>
              <div className="field">
                <label>{t.create.hiddenA}</label>
                <input value={hiddenSecret} onChange={(e) => setHiddenSecret(e.target.value)} placeholder="Never shown publicly or to claimants" required />
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={vaccinated} onChange={(e) => setVaccinated(e.target.checked)} /> {t.create.vaccinated}
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={sterilised} onChange={(e) => setSterilised(e.target.checked)} /> {t.create.sterilised}
            </label>
          </div>

          {user?.role === 'verified_rescuer' && type === 'adoptable' && (
            <div className="field">
              <label>{t.post.costNoteLabel}</label>
              <input value={costNote} onChange={(e) => setCostNote(e.target.value)} placeholder="e.g. Plain note: sterilisation receipt ₹1200 shared at vet clinic; no payment via app." />
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 14, fontWeight: 600, cursor: 'pointer' }}>
            <input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} style={{ marginTop: 4 }} />
            <span>{t.create.antiSalePledge}</span>
          </label>

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ width: '100%' }}>
            {submitting ? t.common.loading : t.create.submit}
          </button>
        </form>
      </div>
    </div>
  );
}
