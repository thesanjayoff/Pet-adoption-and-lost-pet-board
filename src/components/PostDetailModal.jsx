import React, { useEffect, useState } from 'react';
import {
  X, ShieldCheck, FileDown, Printer, Share2, Flag, Eye, CheckCircle2, RefreshCw, MapPin, AlertTriangle,
} from 'lucide-react';
import StandingWarning from './StandingWarning.jsx';
import { apiFetch, getAnonPostToken, saveThreadToken } from '../lib/api.js';

export default function PostDetailModal({ postId, lang, t, onClose, onUpdated, onSelectPost }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [useImgSim, setUseImgSim] = useState(false);
  const [revealedPhotos, setRevealedPhotos] = useState({});
  const [feedback, setFeedback] = useState('');

  // Relay form
  const [relayName, setRelayName] = useState('');
  const [relayAnswer, setRelayAnswer] = useState('');
  const [relayMsg, setRelayMsg] = useState('');
  const [relayResult, setRelayResult] = useState(null);

  // Sighting form
  const [sightingNote, setSightingNote] = useState('');

  // Report form
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');

  async function load(imgSim = useImgSim) {
    setLoading(true);
    setError('');
    try {
      const token = getAnonPostToken(postId);
      const res = await apiFetch(
        `/api/posts/${encodeURIComponent(postId)}?imageSimilarity=${imgSim}&lang=${lang}`,
        { headers: token ? { 'x-post-token': token } : {} }
      );
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(useImgSim);
  }, [postId, useImgSim, lang]);

  if (loading && !data) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-sheet">
          <p>{t.common.loading}</p>
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t.common.close}</button>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-sheet">
          <p>{error || 'Not found'}</p>
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t.common.close}</button>
        </div>
      </div>
    );
  }

  const { post, isOwner, matches, whatsappShareUrl } = data;
  const anonToken = getAnonPostToken(post.id);
  const ownerHeaders = anonToken ? { 'x-post-token': anonToken } : {};

  async function handleRelaySubmit(e) {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await apiFetch(`/api/posts/${post.id}/relay`, {
        method: 'POST',
        body: {
          claimantLabel: relayName,
          hiddenDetailAnswer: relayAnswer,
          message: relayMsg,
        },
      });
      saveThreadToken(res.threadId, res.claimantToken, lang === 'ta' ? post.titleTa : post.titleEn);
      setRelayResult(res);
      setRelayMsg('');
      setRelayAnswer('');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleSighting(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/posts/${post.id}/sightings`, {
        method: 'POST',
        body: { note: sightingNote, areaId: post.areaId },
      });
      setSightingNote('');
      setFeedback(lang === 'ta' ? 'பார்த்த குறிப்பு சேர்க்கப்பட்டது.' : 'Sighting added to public timeline.');
      load();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleRenew() {
    try {
      await apiFetch(`/api/posts/${post.id}/renew`, { method: 'POST', headers: ownerHeaders });
      setFeedback(lang === 'ta' ? 'பதிவு 21 நாட்களுக்கு நீட்டிக்கப்பட்டது.' : 'Post confirmed active and renewed for 21 days.');
      load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleClose(outcome) {
    try {
      await apiFetch(`/api/posts/${post.id}/close`, {
        method: 'POST',
        headers: ownerHeaders,
        body: { outcome },
      });
      setFeedback(lang === 'ta' ? 'நிலை புதுப்பிக்கப்பட்டது.' : `Post closed as ${outcome}.`);
      load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleReport(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/posts/${post.id}/report`, {
        method: 'POST',
        body: { reason: reportReason || 'Suspicious listing' },
      });
      setShowReport(false);
      setReportReason('');
      setFeedback(lang === 'ta' ? 'புகார் மதிப்பீட்டாளர்களுக்கு அனுப்பப்பட்டது.' : 'Report submitted to moderators.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleMatchDecision(candidateId, decision, score) {
    try {
      await apiFetch(`/api/posts/${post.id}/matches/decision`, {
        method: 'POST',
        headers: ownerHeaders,
        body: { candidateId, decision, score },
      });
      setFeedback(`Match marked as ${decision}. Never auto-contacted.`);
      load();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={lang === 'ta' ? post.titleTa : post.titleEn} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-sheet">
        <div className="modal-header">
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
              <span className={`badge badge-${post.type}`}>{t.filters[post.type] || post.type}</span>
              <span className="badge badge-status">{t.status[post.status] || post.status}</span>
              {post.rescuer?.verified && (
                <span className="badge badge-verified">
                  <ShieldCheck size={13} /> {t.post.verifiedBadge} ({String(post.rescuer.verifiedAt || '').slice(0, 10)})
                </span>
              )}
              {post.isDemo && <span className="badge badge-status">DEMO</span>}
            </div>
            <h2 style={{ margin: 0 }}>{lang === 'ta' ? post.titleTa : post.titleEn}</h2>
            {lang === 'en' && post.titleTa && post.titleTa !== post.titleEn && (
              <div style={{ color: 'var(--ink-muted)', fontSize: '0.92rem' }}>{post.titleTa}</div>
            )}
          </div>
          <button type="button" className="btn btn-secondary btn-sm no-print" onClick={onClose} aria-label={t.common.close}>
            <X size={18} />
          </button>
        </div>

        <StandingWarning t={t} />

        {feedback && <div className="info-banner" role="status">{feedback}</div>}

        {/* Photos */}
        {post.photosHidden ? (
          <div className="panel" style={{ background: 'var(--surface-muted)' }}>{t.post.photosHidden}</div>
        ) : post.photos?.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: post.photos.length > 1 ? 'repeat(auto-fit, minmax(190px, 1fr))' : '1fr', gap: 8, marginBottom: 12 }}>
            {post.photos.map((ph) => {
              const hidden = (ph.hasGraphicWarning || ph.requiresFaceBlur) && !revealedPhotos[ph.id];
              return (
                <div key={ph.id} className="post-card-img" style={{ borderRadius: 12, maxHeight: 320 }}>
                  <img src={ph.url} alt={post.titleEn} className={hidden ? 'blurred' : ''} />
                  {hidden && (
                    <div className="img-overlay">
                      <AlertTriangle size={22} style={{ marginBottom: 6 }} />
                      <span>{ph.hasGraphicWarning ? t.post.graphicWarning : t.post.faceBlurNote}</span>
                      <button type="button" className="btn btn-secondary btn-sm no-print" style={{ marginTop: 8 }} onClick={() => setRevealedPhotos((p) => ({ ...p, [ph.id]: true }))}>
                        <Eye size={14} /> {t.post.showPhoto}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Details Panel */}
        <div className="panel">
          <p style={{ marginTop: 0 }}>{lang === 'ta' ? post.descriptionTa : post.descriptionEn}</p>
          <div className="post-meta" style={{ gap: '8px 16px', marginBottom: 8 }}>
            <span><strong>{t.create.species}:</strong> {t.filters[post.species] || post.species} {post.breedMix ? `(${post.breedMix})` : ''}</span>
            <span><strong>{t.create.size}:</strong> {post.size || '-'}</span>
            <span><strong>{t.create.sex}:</strong> {post.sex || '-'}</span>
            <span><strong>{t.create.age}:</strong> {post.ageApprox || '-'}</span>
            <span><strong>{t.create.colours}:</strong> {post.colours || '-'}</span>
            {post.markings && <span><strong>{t.create.markings}:</strong> {post.markings}</span>}
            <span><strong>{t.create.collarTag}:</strong> {post.collarTag} {post.collarNote ? `(${post.collarNote})` : ''}</span>
            <span><strong>{t.create.microchip}:</strong> {post.microchipStatus}</span>
            <span><strong>{t.create.behaviour}:</strong> {post.behaviour}</span>
            {post.holderStatus && <span><strong>{t.create.holderStatus}:</strong> {post.holderStatus}</span>}
            {post.vaccinated && <span>✓ {t.create.vaccinated}</span>}
            {post.sterilised && <span>✓ {t.create.sterilised}</span>}
          </div>
          {post.costNote && (
            <div style={{ fontSize: '0.84rem', background: 'var(--surface-muted)', padding: '8px 10px', borderRadius: 8, marginTop: 6 }}>
              <strong>{t.post.costNoteLabel}:</strong> {post.costNote}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', color: 'var(--ink-muted)', marginTop: 10 }}>
            <MapPin size={15} />
            <span>{post.areaLabel} — {t.post.approxArea} (~{post.precisionMeters}m)</span>
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 4 }}>
            {t.post.lastConfirmed}: {String(post.lastConfirmedAt).slice(0, 10)} • {t.post.expires}: {String(post.expiresAt).slice(0, 10)}
          </div>
          {post.outcomeNote && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              <CheckCircle2 size={16} /> <span>{post.outcomeNote}</span>
            </div>
          )}
        </div>

        {/* Share & Poster Actions */}
        <div className="panel no-print">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <a className="btn btn-secondary btn-sm" href={`/api/posts/${post.id}/poster.pdf`} target="_blank" rel="noreferrer">
              <FileDown size={15} /> {t.post.posterPdfBtn}
            </a>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer size={15} /> {t.post.printPosterBtn}
            </button>
            <a className="btn btn-primary btn-sm" href={whatsappShareUrl} target="_blank" rel="noreferrer">
              <Share2 size={15} /> {t.post.whatsappBtn}
            </a>
            <a className="btn btn-secondary btn-sm" href={`/api/posts/${post.id}/share-card.svg`} target="_blank" rel="noreferrer">
              {t.post.shareCardBtn}
            </a>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowReport((v) => !v)}>
              <Flag size={15} /> {t.post.reportBtn}
            </button>
          </div>
          {showReport && (
            <form onSubmit={handleReport} style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input value={reportReason} onChange={(e) => setReportReason(e.target.value)} placeholder="Why are you reporting this post?" style={{ flex: 1, minWidth: 200, minHeight: 40, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)' }} required />
              <button type="submit" className="btn btn-danger btn-sm">Submit report</button>
            </form>
          )}
        </div>

        {/* Owner One-Tap Lifecycle Controls */}
        {(isOwner || Boolean(anonToken)) && (
          <div className="panel no-print" style={{ borderColor: 'var(--primary)' }}>
            <h3>{lang === 'ta' ? 'உங்கள் பதிவு கட்டுப்பாடு' : 'Manage your post'}</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRenew}>
                <RefreshCw size={14} /> {t.post.renewBtn}
              </button>
              {post.status !== 'reunited' && post.status !== 'adopted' && (
                <>
                  {post.type === 'adoptable' ? (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleClose('adopted')}>
                      <CheckCircle2 size={14} /> {t.post.closeAdoptedBtn}
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleClose('reunited')}>
                      <CheckCircle2 size={14} /> {t.post.closeReunitedBtn}
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleClose('closed')}>
                    {t.post.closeBtn}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Possible Matches (Lost <-> Found) */}
        {['lost', 'found'].includes(post.type) && (
          <div className="panel no-print">
            <h3>{t.post.matchesTitle}</h3>
            <p className="field-hint" style={{ marginTop: 0 }}>{t.post.matchesNote}</p>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', marginBottom: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={useImgSim} onChange={(e) => setUseImgSim(e.target.checked)} />
              {t.post.imgSimToggle}
            </label>
            {matches.length === 0 ? (
              <p className="field-hint">No strong match suggestions yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {matches.map((m) => (
                  <div key={m.candidateId} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong>{lang === 'ta' ? m.titleTa : m.titleEn}</strong>
                      <div className="field-hint">
                        Score: {Math.round(m.score * 100)}% • {m.distanceKm !== null ? `${m.distanceKm} km` : m.areaLabel} • {m.reasons.join(', ')}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSelectPost(m.candidateId)}>View</button>
                      {(isOwner || Boolean(anonToken)) && (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleMatchDecision(m.candidateId, 'confirmed', m.score)}>Possible</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleMatchDecision(m.candidateId, 'dismissed', m.score)}>Dismiss</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Relay Contact Form */}
        {['open', 'matched'].includes(post.status) && (
          <div className="panel no-print">
            <h3>{t.post.relayTitle}</h3>
            <p className="field-hint" style={{ marginTop: 0 }}>{t.post.relayNote}</p>
            {relayResult ? (
              <div className="info-banner" style={{ flexDirection: 'column' }}>
                <strong>{t.post.relaySent}</strong>
                <code>Thread: {relayResult.threadId}</code>
                <code>Token: {relayResult.claimantToken}</code>
                {relayResult.scamWarning && (
                  <span style={{ color: 'var(--lost)' }}>
                    Warning: message flagged for moderator review ({relayResult.scamWarning.flags.join(', ')}).
                  </span>
                )}
              </div>
            ) : (
              <form onSubmit={handleRelaySubmit}>
                <div className="field">
                  <label>{t.post.yourName}</label>
                  <input value={relayName} onChange={(e) => setRelayName(e.target.value)} maxLength={60} />
                </div>
                {post.hasHiddenDetailQuestion && (
                  <div className="field">
                    <label>{t.post.hiddenQuestionLabel}: {lang === 'ta' ? post.hiddenDetailQuestionTa : post.hiddenDetailQuestionEn}</label>
                    <input value={relayAnswer} onChange={(e) => setRelayAnswer(e.target.value)} placeholder={t.post.hiddenAnswerPlaceholder} required />
                  </div>
                )}
                <div className="field">
                  <label>Message</label>
                  <textarea value={relayMsg} onChange={(e) => setRelayMsg(e.target.value)} placeholder={t.post.messagePlaceholder} required />
                </div>
                <button type="submit" className="btn btn-primary">{t.post.sendRelay}</button>
              </form>
            )}
          </div>
        )}

        {/* Public Timeline & Sighting Form */}
        <div className="panel">
          <h3>{t.post.timelineTitle}</h3>
          <ul className="timeline">
            {(post.timeline || []).map((ev) => (
              <li key={ev.id}>
                <div className="tl-date">{String(ev.createdAt).slice(0, 16).replace('T', ' ')}</div>
                <div>{lang === 'ta' ? ev.messageTa : ev.messageEn}</div>
              </li>
            ))}
          </ul>
          {['open', 'matched'].includes(post.status) && (
            <form onSubmit={handleSighting} className="no-print" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input value={sightingNote} onChange={(e) => setSightingNote(e.target.value)} placeholder={t.post.sightingPlaceholder} style={{ flex: 1, minWidth: 200, minHeight: 42, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border)' }} required />
              <button type="submit" className="btn btn-secondary btn-sm">{t.post.sendSighting}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
