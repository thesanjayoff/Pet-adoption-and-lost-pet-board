import React, { useEffect, useState } from 'react';
import {
  ShieldCheck, BookOpen, PhoneCall, PawPrint, Bell, BarChart3, Gavel, FlaskConical, Lock, Download, Trash2,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.js';

export default function MoreViews({ user, config, lang, t, onAuthChange }) {
  const [tab, setTab] = useState('resources');
  const [rescuers, setRescuers] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [resources, setResources] = useState([]);
  const [community, setCommunity] = useState({ records: [] });
  const [stats, setStats] = useState(null);
  const [modQueue, setModQueue] = useState(null);
  const [evalData, setEvalData] = useState(null);
  const [aiSummary, setAiSummary] = useState(null);
  const [feedback, setFeedback] = useState('');

  // Alert subscription form
  const [alertArea, setAlertArea] = useState(config?.areas?.[0]?.id || 'banyan-circle');
  const [alertRadius, setAlertRadius] = useState(3);
  const [quietStart, setQuietStart] = useState('21:00');
  const [quietEnd, setQuietEnd] = useState('07:00');
  const [dailyCap, setDailyCap] = useState(3);

  async function loadTab(next) {
    setFeedback('');
    try {
      if (next === 'rescuers') setRescuers((await apiFetch('/api/rescuers')).rescuers);
      if (next === 'directory') setDirectory((await apiFetch('/api/directory')).entries);
      if (next === 'resources') setResources((await apiFetch('/api/resources')).resources);
      if (next === 'community') setCommunity(await apiFetch('/api/community-animals'));
      if (next === 'stats') setStats(await apiFetch('/api/stats'));
      if (next === 'evaluation') setEvalData(await apiFetch('/api/evaluation'));
      if (next === 'moderation') {
        if (user && ['moderator', 'admin'].includes(user.role)) {
          setModQueue(await apiFetch('/api/moderation/queue'));
        } else {
          setModQueue(null);
        }
      }
    } catch (err) {
      setFeedback(err.message);
    }
  }

  useEffect(() => {
    loadTab(tab);
  }, [tab, user]);

  async function reportDir(id) {
    try {
      await apiFetch(`/api/directory/${id}/report`, { method: 'POST', body: { note: 'Reported incorrect hours/details from UI' } });
      setFeedback(lang === 'ta' ? 'தகவல் புகார் அனுப்பப்பட்டது.' : 'Correction report sent to moderators.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function subscribeAlert(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/alerts', {
        method: 'POST',
        body: { areaId: alertArea, radiusKm: Number(alertRadius), quietStart, quietEnd, dailyCap: Number(dailyCap), types: ['lost', 'found'] },
      });
      setFeedback(`Alert saved (${res.alertId}). ${res.note}`);
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function resolveMod(id, action) {
    try {
      await apiFetch(`/api/moderation/items/${id}/resolve`, { method: 'POST', body: { action, note: `Moderator action: ${action}` } });
      setFeedback(`Item ${action}d.`);
      loadTab('moderation');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function runModAiSummary(id) {
    try {
      const res = await apiFetch(`/api/moderation/items/${id}/ai-summary`, { method: 'POST' });
      setAiSummary({ id, ...res });
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function verifyRescuer(id) {
    try {
      await apiFetch(`/api/admin/rescuers/${id}/verify`, { method: 'POST', body: { verified: true, note: 'Verified via admin console' } });
      setFeedback('Rescuer verified and logged in hash-chained audit.');
      loadTab('moderation');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function exportMyData() {
    try {
      const data = await apiFetch('/api/privacy/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'uyir-nanbar-my-data.json';
      a.click();
      URL.revokeObjectURL(url);
      setFeedback('Personal data exported as JSON.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function deleteMyAccount() {
    if (!window.confirm('Permanently erase your account and owned posts?')) return;
    try {
      await apiFetch('/api/privacy/account', { method: 'DELETE' });
      setAuthToken('');
      onAuthChange?.(null);
      setFeedback('Account and owned posts permanently deleted.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  const tabs = [
    { id: 'resources', label: t.more.resources, icon: BookOpen },
    { id: 'rescuers', label: t.more.rescuers, icon: ShieldCheck },
    { id: 'directory', label: t.more.directory, icon: PhoneCall },
    { id: 'community', label: t.more.community, icon: PawPrint },
    { id: 'alerts', label: t.more.alerts, icon: Bell },
    { id: 'stats', label: t.more.stats, icon: BarChart3 },
    { id: 'moderation', label: t.more.moderation, icon: Gavel },
    { id: 'evaluation', label: t.more.evaluation, icon: FlaskConical },
    { id: 'privacy', label: t.more.privacy, icon: Lock },
  ];

  return (
    <div>
      <div className="subnav-grid">
        {tabs.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" className={`subnav-btn ${tab === item.id ? 'active' : ''}`} onClick={() => setTab(item.id)}>
              <Icon size={16} /> <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && <div className="info-banner" role="status">{feedback}</div>}

      {tab === 'resources' && resources.map((r) => (
        <article key={r.id} className="panel">
          <h3>{lang === 'ta' ? r.titleTa : r.titleEn}</h3>
          <p className="field-hint" style={{ marginTop: 0 }}>{lang === 'ta' ? r.summaryTa : r.summaryEn}</p>
          <p style={{ whiteSpace: 'pre-line', marginBottom: 10 }}>{lang === 'ta' ? r.bodyTa : r.bodyEn}</p>
          <div className="field-hint">
            <strong>{t.common.source}:</strong> {r.sourceName} {r.sourceUrl && (<a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.sourceUrl}</a>)} • <strong>{t.common.reviewed}:</strong> {r.reviewedAt} ({r.reviewedBy})
          </div>
        </article>
      ))}

      {tab === 'rescuers' && rescuers.map((r) => (
        <article key={r.id} className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <h3 style={{ margin: 0 }}>{lang === 'ta' ? r.nameTa : r.nameEn}</h3>
            <span className="badge badge-verified"><ShieldCheck size={13} /> {t.common.verified}: {String(r.verifiedAt || '').slice(0, 10)}</span>
          </div>
          <p className="field-hint">
            Type: {r.type} • Reg: {r.registrationNumber || 'N/A'} • Capacity: <strong>{r.capacityStatus.toUpperCase()}</strong> • Active adoptable: {r.activeAdoptableCount}
          </p>
          <p>{lang === 'ta' ? r.capacityNoteTa : r.capacityNoteEn}</p>
          <p><strong>Process:</strong> {lang === 'ta' ? r.adoptionProcessTa : r.adoptionProcessEn}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {r.checklist.map((item) => <span key={item} className="badge badge-status">✓ {item}</span>)}
          </div>
        </article>
      ))}

      {tab === 'directory' && directory.map((d) => (
        <article key={d.id} className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <h3 style={{ margin: 0 }}>{lang === 'ta' ? d.nameTa : d.nameEn}</h3>
            <span className="badge badge-status">{d.isDemo ? t.common.demoEntry : d.category.toUpperCase()}</span>
          </div>
          <p style={{ margin: '6px 0' }}>{lang === 'ta' ? d.hoursTa : d.hoursEn} • <strong>{d.contactDisplay}</strong></p>
          <div className="field-hint">Services: {d.services.join(', ')} • {t.common.source}: {d.sourceName} • {t.common.reviewed}: {d.verifiedAt}</div>
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => reportDir(d.id)}>{t.common.reportIncorrect}</button>
        </article>
      ))}

      {tab === 'community' && (
        <div>
          <div className="warning-strip">
            <div>{lang === 'ta' ? community.neutralityNoteTa : community.neutralityNoteEn}</div>
          </div>
          {community.records.map((c) => (
            <article key={c.id} className="panel">
              <h3>{c.codeName}</h3>
              <p>{lang === 'ta' ? c.descriptionTa : c.descriptionEn}</p>
              <div className="post-meta">
                <span>ABC: <strong>{c.abcStatus}</strong></span>
                <span>ARV: <strong>{c.arvStatus}</strong></span>
                <span>Ear-notched: {c.earNotched ? 'Yes' : 'No'}</span>
                <span>Next due: {c.nextDueAt || '-'}</span>
              </div>
              {c.careNotes && <p className="field-hint">{c.careNotes}</p>}
            </article>
          ))}
        </div>
      )}

      {tab === 'alerts' && (
        <div className="panel">
          <h3>{t.more.alerts}</h3>
          <p className="field-hint">Opt-in area alerts with quiet hours & daily frequency caps. No bulk messaging provider is used by default.</p>
          <form onSubmit={subscribeAlert} className="form-grid">
            <div className="field">
              <label>{t.create.area}</label>
              <select value={alertArea} onChange={(e) => setAlertArea(e.target.value)}>
                {(config?.areas || []).map((a) => <option key={a.id} value={a.id}>{lang === 'ta' ? a.nameTa : a.nameEn}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Radius (km)</label>
              <input type="number" min={1} max={10} value={alertRadius} onChange={(e) => setAlertRadius(e.target.value)} />
            </div>
            <div className="field">
              <label>Quiet hours start</label>
              <input type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} />
            </div>
            <div className="field">
              <label>Quiet hours end</label>
              <input type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} />
            </div>
            <div className="field">
              <label>Daily cap</label>
              <input type="number" min={1} max={10} value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', marginBottom: 10 }}>
              <button type="submit" className="btn btn-primary">Save alert</button>
            </div>
          </form>
        </div>
      )}

      {tab === 'stats' && stats && (
        <div>
          <div className="stats-row">
            <div className="stat-card"><div className="stat-val">{stats.totals.active || 0}</div><div className="stat-lbl">Active posts</div></div>
            <div className="stat-card"><div className="stat-val">{stats.totals.reunited || 0}</div><div className="stat-lbl">Reunited</div></div>
            <div className="stat-card"><div className="stat-val">{stats.totals.adopted || 0}</div><div className="stat-lbl">Adopted</div></div>
            <div className="stat-card"><div className="stat-val">{stats.totals.verifiedRescuers || 0}</div><div className="stat-lbl">Verified rescuers</div></div>
          </div>
          <div className="panel">
            <h3>Aggregate by area (no individual data)</h3>
            {stats.byArea.map((a) => (
              <div key={a.area_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>{a.area_id}</span>
                <span>Active: {a.active} • Reunited: {a.reunited} • Adopted: {a.adopted}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'moderation' && (
        <div className="panel">
          <h3>{t.more.moderation}</h3>
          {!user || !['moderator', 'admin'].includes(user.role) ? (
            <p className="field-hint">Sign in as Moderator (+919000000002) or Admin (+919000000001) in Inbox to review the queue and hash-chained audit log.</p>
          ) : !modQueue ? <p>{t.common.loading}</p> : (
            <>
              <div className="info-banner">
                Audit chain integrity: <strong>{modQueue.auditChain.valid ? 'VALID' : 'BROKEN'}</strong> ({modQueue.auditChain.count} entries)
              </div>
              <h4>Open Queue ({modQueue.items.filter((i) => i.status === 'open').length})</h4>
              {modQueue.items.map((m) => (
                <div key={m.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <strong>{m.kind} ({m.targetType}: {m.targetId})</strong>
                    <span className={`badge ${m.severity === 'high' ? 'badge-danger' : 'badge-status'}`}>{m.severity} • {m.status}</span>
                  </div>
                  <p style={{ margin: '6px 0' }}>{m.reason}</p>
                  {m.status === 'open' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {m.targetType === 'post' && (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => resolveMod(m.id, 'approve')}>Approve</button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => resolveMod(m.id, 'remove')}>Remove</button>
                        </>
                      )}
                      {m.targetType === 'thread' && (
                        <>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => resolveMod(m.id, 'block_thread')}>Block thread</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => runModAiSummary(m.id)}>Optional AI summary</button>
                        </>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => resolveMod(m.id, 'dismiss')}>Dismiss</button>
                    </div>
                  )}
                  {aiSummary?.id === m.id && (
                    <pre className="code-box" style={{ marginTop: 8 }}>{JSON.stringify({ summary: aiSummary.summary, injectionDetected: aiSummary.injectionDetected, payloadSent: aiSummary.payloadSent }, null, 2)}</pre>
                  )}
                </div>
              ))}
              {modQueue.pendingRescuers?.length > 0 && (
                <>
                  <h4>Pending Rescuer Verifications</h4>
                  {modQueue.pendingRescuers.map((r) => (
                    <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, border: '1px solid var(--border)', borderRadius: 8 }}>
                      <span>{r.nameEn} ({r.registrationNumber || 'no reg'})</span>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => verifyRescuer(r.id)}>Verify</button>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'evaluation' && evalData && (
        <div>
          <div className="panel">
            <h3>Matching quality ({evalData.matching.pairCount} labelled pairs)</h3>
            <p className="field-hint">{evalData.matching.note}</p>
            <div className="form-grid">
              <div className="stat-card">
                <div className="stat-lbl">Metadata only</div>
                <div className="stat-val" style={{ fontSize: '1.2rem' }}>P {evalData.matching.withoutImageSimilarity.precision} / R {evalData.matching.withoutImageSimilarity.recall}</div>
                <div className="stat-lbl">F1 {evalData.matching.withoutImageSimilarity.f1} • Time saved {evalData.matching.withoutImageSimilarity.timeSavedPct}%</div>
              </div>
              <div className="stat-card">
                <div className="stat-lbl">+ Image Similarity (dHash)</div>
                <div className="stat-val" style={{ fontSize: '1.2rem' }}>P {evalData.matching.withImageSimilarity.precision} / R {evalData.matching.withImageSimilarity.recall}</div>
                <div className="stat-lbl">F1 {evalData.matching.withImageSimilarity.f1} • Time saved {evalData.matching.withImageSimilarity.timeSavedPct}%</div>
              </div>
            </div>
          </div>
          <div className="panel">
            <h3>Anti-scam & anti-sale harness</h3>
            <p>Scam detection rate: <strong>{Math.round(evalData.antiScam.detectionRate * 100)}%</strong> • False positives: <strong>{Math.round(evalData.antiScam.falsePositiveRate * 100)}%</strong> • Sale block rate: <strong>{Math.round(evalData.antiScam.saleBlockRate * 100)}%</strong></p>
            <p className="field-hint">{evalData.pilot.baselineComparison.note}</p>
          </div>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="panel">
          <h3>{t.more.privacy}</h3>
          <p>
            {lang === 'ta'
              ? 'இந்த தனியுரிமை அறிவிப்பு இந்தியாவின் DPDP சட்டம் 2023 கொள்கைகளுக்கு ஏற்ப எழுதப்பட்டுள்ளது (சட்ட ஆலோசனை அல்ல). விளம்பரம், கண்காணிப்பு அல்லது தரவு விற்பனை இல்லை. உங்கள் புகைப்பட மெட்டாடேட்டா நீக்கப்பட்டு, தோராயமான பகுதி மட்டுமே காட்டப்படும்.'
              : 'Plain-language privacy notice aligned with India’s Digital Personal Data Protection (DPDP) Act, 2023 principles (not legal advice). No ads, no third-party tracking, no data sales. Photos are stripped of EXIF/GPS metadata, locations are rounded, and contact details stay encrypted behind the board relay.'}
          </p>
          <p className="field-hint">Privacy contact: {config?.privacyContact}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={exportMyData} disabled={!user}>
              <Download size={15} /> Export my data (JSON)
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={deleteMyAccount} disabled={!user}>
              <Trash2 size={15} /> Delete my account & posts
            </button>
          </div>
          {!user && <p className="field-hint">Sign in via Inbox to export or delete your account data.</p>}
        </div>
      )}
    </div>
  );
}
