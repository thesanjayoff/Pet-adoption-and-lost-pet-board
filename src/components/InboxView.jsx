import React, { useEffect, useState } from 'react';
import { Lock, CheckCircle2, XCircle, Ban, MessageSquare, ShieldAlert } from 'lucide-react';
import StandingWarning from './StandingWarning.jsx';
import { apiFetch, getSavedThreadTokens, setAuthToken } from '../lib/api.js';

export default function InboxView({ user, config, lang, t, onAuthChange }) {
  const [phone, setPhone] = useState('+919000000021');
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState('');
  const [inbox, setInbox] = useState({ received: [], sent: [] });
  const [activeSaved, setActiveSaved] = useState(null);
  const [replyText, setReplyText] = useState({});
  const [handoverText, setHandoverText] = useState({});
  const [feedback, setFeedback] = useState('');

  async function loadInbox() {
    if (!user) return;
    try {
      const res = await apiFetch('/api/inbox');
      setInbox(res);
    } catch (err) {
      setFeedback(err.message);
    }
  }

  useEffect(() => {
    loadInbox();
  }, [user]);

  async function requestCode(e) {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await apiFetch('/api/auth/otp/request', { method: 'POST', body: { phone } });
      setChallenge(res);
      if (res.devCode) setOtp(res.devCode);
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function verifyCode(e) {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        body: { challengeId: challenge.challengeId, code: otp },
      });
      setAuthToken(res.token);
      setChallenge(null);
      setOtp('');
      onAuthChange?.(res.user);
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function decide(threadId, decision) {
    setFeedback('');
    try {
      await apiFetch(`/api/threads/${threadId}/decide`, {
        method: 'POST',
        body: { decision, note: replyText[threadId] || '' },
      });
      setReplyText((p) => ({ ...p, [threadId]: '' }));
      setFeedback(`Thread updated: ${decision}.`);
      loadInbox();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function blockThread(threadId) {
    try {
      await apiFetch(`/api/threads/${threadId}/block`, { method: 'POST', body: { reason: 'Blocked from inbox' } });
      setFeedback('Conversation blocked and contact revoked.');
      loadInbox();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function saveHandover(threadId) {
    try {
      await apiFetch(`/api/threads/${threadId}/handover`, { method: 'POST', body: { note: handoverText[threadId] || '' } });
      setFeedback('Handover note saved.');
      loadInbox();
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function openSavedThread(entry) {
    try {
      const res = await apiFetch(`/api/threads/${entry.threadId}`, {
        headers: { 'x-thread-token': entry.token },
      });
      setActiveSaved(res.thread);
    } catch (err) {
      setFeedback(err.message);
    }
  }

  const savedList = getSavedThreadTokens();

  return (
    <div>
      <StandingWarning t={t} />
      {feedback && <div className="info-banner" role="status">{feedback}</div>}

      {!user ? (
        <div className="panel">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Lock size={20} /> {t.common.signIn}</h2>
          <p className="field-hint">
            {config?.devShowOtp
              ? 'Demo OTP accounts: +919000000021 (Owner), +919000000002 (Moderator), +919000000001 (Admin), +919000000011 (Verified Rescuer). In dev mode, the OTP appears below.'
              : 'Sign in using a one-time password sent to your phone.'}
          </p>
          {!challenge ? (
            <form onSubmit={requestCode} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919000000021" style={{ flex: 1, minWidth: 200, minHeight: 44, padding: '8px 12px', borderRadius: 10, border: '1.5px solid var(--border)' }} required />
              <button type="submit" className="btn btn-primary">Send OTP</button>
            </form>
          ) : (
            <form onSubmit={verifyCode} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {challenge.devCode && (
                <div className="info-banner">Dev OTP code: <strong>{challenge.devCode}</strong></div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit OTP" style={{ flex: 1, minHeight: 44, padding: '8px 12px', borderRadius: 10, border: '1.5px solid var(--border)' }} required />
                <button type="submit" className="btn btn-primary">Verify & sign in</button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <>
          <div className="panel">
            <h2 style={{ marginTop: 0 }}>{lang === 'ta' ? 'வந்த தொடர்பு கோரிக்கைகள்' : 'Received relay requests'} ({inbox.received.length})</h2>
            {inbox.received.length === 0 ? (
              <p className="field-hint">No incoming relay messages yet.</p>
            ) : inbox.received.map((th) => (
              <div key={th.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <strong>{lang === 'ta' ? th.postTitleTa : th.postTitleEn} — {th.claimantLabel}</strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span className="badge badge-status">{th.status}</span>
                    {th.scamSeverity !== 'none' && (
                      <span className="badge badge-danger"><ShieldAlert size={12} /> Scam flag: {th.scamSeverity}</span>
                    )}
                  </div>
                </div>
                {th.ownerHiddenDetailRef && (
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    <strong>Your secret detail:</strong> {th.ownerHiddenDetailRef}
                  </div>
                )}
                {th.hiddenDetailAnswer && (
                  <div style={{ background: 'var(--warn-bg)', padding: '6px 10px', borderRadius: 8, marginTop: 6, fontSize: '0.88rem' }}>
                    <strong>Claimant’s answer:</strong> {th.hiddenDetailAnswer}
                  </div>
                )}
                {th.messages.map((m) => (
                  <div key={m.id} style={{ fontSize: '0.88rem', marginTop: 6, padding: '6px 10px', background: m.senderRole === 'poster' ? 'var(--primary-soft)' : 'var(--surface-muted)', borderRadius: 8 }}>
                    <strong>{m.senderRole}:</strong> {m.body}
                    {m.scamFlags?.length > 0 && <div style={{ color: 'var(--lost)', fontSize: '0.78rem' }}>Flags: {m.scamFlags.join(', ')}</div>}
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  <input value={replyText[th.id] || ''} onChange={(e) => setReplyText((p) => ({ ...p, [th.id]: e.target.value }))} placeholder="Optional note (e.g. meet at library gate)" style={{ flex: 1, minWidth: 180, minHeight: 38, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)' }} />
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => decide(th.id, 'approved')}><CheckCircle2 size={14} /> Approve & share contact</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => decide(th.id, 'more_info')}><MessageSquare size={14} /> Ask more</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => decide(th.id, 'declined')}><XCircle size={14} /> Decline</button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => blockThread(th.id)}><Ban size={14} /> Block</button>
                </div>
                {th.contactReleased && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    <input value={handoverText[th.id] ?? th.handoverNote} onChange={(e) => setHandoverText((p) => ({ ...p, [th.id]: e.target.value }))} placeholder="Handover outcome note (public place, vet records checked)" style={{ flex: 1, minHeight: 36, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)' }} />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => saveHandover(th.id)}>Save handover note</button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="panel">
            <h2 style={{ marginTop: 0 }}>{lang === 'ta' ? 'நீங்கள் அனுப்பிய செய்திகள்' : 'Sent relay messages'} ({inbox.sent.length})</h2>
            {inbox.sent.length === 0 ? (
              <p className="field-hint">No sent relay requests yet.</p>
            ) : inbox.sent.map((th) => (
              <div key={th.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, marginBottom: 8 }}>
                <strong>{lang === 'ta' ? th.postTitleTa : th.postTitleEn}</strong> — <span className="badge badge-status">{th.status}</span>
                {th.contactReleased && th.releasedContact ? (
                  <div className="info-banner" style={{ marginTop: 8 }}>
                    <strong>Released contact (approved for this thread only):</strong> {th.releasedContact}
                  </div>
                ) : (
                  <p className="field-hint">Contact stays hidden until the poster approves your message.</p>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {savedList.length > 0 && (
        <div className="panel">
          <h3>Saved anonymous relay threads (this device)</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {savedList.map((s) => (
              <button key={s.threadId} type="button" className="btn btn-secondary btn-sm" onClick={() => openSavedThread(s)}>
                {s.label || s.threadId}
              </button>
            ))}
          </div>
          {activeSaved && (
            <div style={{ marginTop: 10, padding: 10, border: '1px solid var(--border)', borderRadius: 10 }}>
              <strong>{activeSaved.postTitleEn}</strong> — Status: {activeSaved.status}
              {activeSaved.contactReleased && activeSaved.releasedContact ? (
                <div className="info-banner" style={{ marginTop: 6 }}>Released contact: {activeSaved.releasedContact}</div>
              ) : (
                <p className="field-hint">Contact not released yet.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
