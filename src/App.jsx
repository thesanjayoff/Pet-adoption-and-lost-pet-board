import React, { useEffect, useState } from 'react';
import {
  Search, Map as MapIcon, PlusCircle, MessageCircle, Grid2x2, ShieldCheck, MapPin, LogOut,
} from 'lucide-react';
import { en } from './i18n/en.js';
import { ta } from './i18n/ta.js';
import { apiFetch, getStoredLang, setStoredLang, setAuthToken } from './lib/api.js';
import StandingWarning from './components/StandingWarning.jsx';
import MapView from './components/MapView.jsx';
import PostDetailModal from './components/PostDetailModal.jsx';
import CreatePostView from './components/CreatePostView.jsx';
import InboxView from './components/InboxView.jsx';
import MoreViews from './components/MoreViews.jsx';

export default function App() {
  const [lang, setLang] = useState(getStoredLang());
  const t = lang === 'ta' ? ta : en;

  const [config, setConfig] = useState(null);
  const [user, setUser] = useState(null);
  const [view, setView] = useState('browse'); // browse | map | post | inbox | more
  const [online, setOnline] = useState(navigator.onLine);

  // Filters
  const [typeFilter, setTypeFilter] = useState('');
  const [speciesFilter, setSpeciesFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [colourFilter, setColourFilter] = useState('');
  const [query, setQuery] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [includeClosed, setIncludeClosed] = useState(false);

  const [listing, setListing] = useState({ total: 0, posts: [], circles: [], clusters: [] });
  const [loading, setLoading] = useState(true);
  const [selectedPostId, setSelectedPostId] = useState(null);

  // Sync URL hash (#post/<id>) for QR posters & share links
  useEffect(() => {
    const syncHash = () => {
      const m = window.location.hash.match(/^#post\/([A-Za-z0-9_-]+)$/);
      if (m) setSelectedPostId(m[1]);
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    apiFetch('/api/config')
      .then((cfg) => {
        setConfig(cfg);
        setUser(cfg.user || null);
        document.title = `${cfg.appName} · ${cfg.appNameTa}`;
      })
      .catch(() => {});
  }, []);

  async function loadPosts() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('type', typeFilter);
      if (speciesFilter) params.set('species', speciesFilter);
      if (areaFilter) params.set('areaId', areaFilter);
      if (colourFilter) params.set('colour', colourFilter);
      if (query.trim()) params.set('q', query.trim());
      if (verifiedOnly) params.set('verifiedOnly', 'true');
      if (includeClosed) params.set('includeClosed', 'true');
      params.set('zoom', '13');
      const res = await apiFetch(`/api/posts?${params.toString()}`);
      setListing(res);
    } catch {
      // Keep last cached posts when offline
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const id = setTimeout(loadPosts, 120);
    return () => clearTimeout(id);
  }, [typeFilter, speciesFilter, areaFilter, colourFilter, query, verifiedOnly, includeClosed]);

  function toggleLang() {
    const next = lang === 'en' ? 'ta' : 'en';
    setLang(next);
    setStoredLang(next);
    document.documentElement.lang = next;
  }

  async function handleLogout() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch {}
    setAuthToken('');
    setUser(null);
  }

  const navItems = [
    { id: 'browse', label: t.nav.browse, icon: Search },
    { id: 'map', label: t.nav.map, icon: MapIcon },
    { id: 'post', label: t.nav.post, icon: PlusCircle },
    { id: 'inbox', label: t.nav.inbox, icon: MessageCircle },
    { id: 'more', label: t.nav.more, icon: Grid2x2 },
  ];

  const appName = config ? (lang === 'ta' ? config.appNameTa : config.appName) : 'Uyir Nanbar';
  const appSub = config ? (lang === 'ta' ? config.cityTa : config.cityEn) : '';

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to main content</a>

      <header className="app-header">
        <div className="header-inner">
          <button type="button" className="brand" onClick={() => setView('browse')}>
            <img src="/icon.svg" alt="" width={36} height={36} />
            <span>
              <div className="brand-name">{appName}</div>
              <div className="brand-sub">{appSub}</div>
            </span>
          </button>

          <nav className="desktop-nav" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className={`nav-pill ${view === item.id ? 'active' : ''}`} onClick={() => setView(item.id)}>
                  <Icon size={17} aria-hidden="true" /> <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="header-actions">
            {user && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout} title={user.displayName}>
                <LogOut size={14} /> <span style={{ display: 'none' }}>{t.common.signOut}</span>
              </button>
            )}
            <button type="button" className="lang-toggle" onClick={toggleLang} aria-label="Switch language">
              {lang === 'en' ? 'தமிழ்' : 'English'}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="container">
        {!online && <div className="offline-banner" role="alert">{t.banner.offline}</div>}

        <div className="info-banner">
          <span>{t.banner.demo}</span>
          <span>{t.banner.noMoney}</span>
        </div>

        {(view === 'browse' || view === 'map') && (
          <>
            <StandingWarning t={t} />

            <div className="search-bar">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.filters.searchPlaceholder}
                aria-label={t.filters.searchPlaceholder}
              />
            </div>

            <div className="chip-row" role="tablist" aria-label="Post type filter">
              {['', 'lost', 'found', 'adoptable', 'sighting'].map((tp) => (
                <button
                  key={tp || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={typeFilter === tp}
                  className={`chip ${tp} ${typeFilter === tp ? 'active' : ''}`}
                  onClick={() => setTypeFilter(tp)}
                >
                  {tp ? t.filters[tp] : t.filters.allTypes}
                </button>
              ))}
            </div>

            <div className="filter-grid">
              <select value={speciesFilter} onChange={(e) => setSpeciesFilter(e.target.value)} aria-label={t.filters.allSpecies}>
                <option value="">{t.filters.allSpecies}</option>
                {['dog', 'cat', 'bird', 'rabbit', 'other'].map((s) => (
                  <option key={s} value={s}>{t.filters[s]}</option>
                ))}
              </select>
              <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label={t.filters.allAreas}>
                <option value="">{t.filters.allAreas}</option>
                {(config?.areas || []).map((a) => (
                  <option key={a.id} value={a.id}>{lang === 'ta' ? a.nameTa : a.nameEn}</option>
                ))}
              </select>
              <input
                value={colourFilter}
                onChange={(e) => setColourFilter(e.target.value)}
                placeholder={lang === 'ta' ? 'நிறம் (எ.கா. வெள்ளை)' : 'Colour (e.g. white, brown)'}
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
                {t.filters.verifiedOnly}
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={includeClosed} onChange={(e) => setIncludeClosed(e.target.checked)} />
                {t.filters.includeClosed}
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span className="field-hint">
                {t.filters.resultsCount.replace('{count}', String(listing.total))}
              </span>
              {(typeFilter || speciesFilter || areaFilter || colourFilter || query || verifiedOnly || includeClosed) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setTypeFilter(''); setSpeciesFilter(''); setAreaFilter('');
                    setColourFilter(''); setQuery(''); setVerifiedOnly(false); setIncludeClosed(false);
                  }}
                >
                  {t.filters.reset}
                </button>
              )}
            </div>
          </>
        )}

        {view === 'browse' && (
          loading && listing.posts.length === 0 ? (
            <p>{t.common.loading}</p>
          ) : (
            <section className="posts-grid" aria-label="Pet listings">
              {listing.posts.map((p) => {
                const firstPhoto = p.photos?.[0];
                const warnBlur = firstPhoto && (firstPhoto.hasGraphicWarning || firstPhoto.requiresFaceBlur);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="post-card"
                    onClick={() => {
                      window.location.hash = `post/${p.id}`;
                      setSelectedPostId(p.id);
                    }}
                  >
                    <div className="post-card-img">
                      {p.photosHidden ? (
                        <div className="img-overlay" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                          {t.post.photosHidden}
                        </div>
                      ) : firstPhoto ? (
                        <>
                          <img src={firstPhoto.url} alt={lang === 'ta' ? p.titleTa : p.titleEn} loading="lazy" className={warnBlur ? 'blurred' : ''} />
                          {warnBlur && <div className="img-overlay">{t.post.graphicWarning}</div>}
                        </>
                      ) : (
                        <div className="img-overlay" style={{ background: 'var(--surface-muted)', color: 'var(--ink-muted)' }}>No photo</div>
                      )}
                      <div className="post-badges">
                        <span className={`badge badge-${p.type}`}>{t.filters[p.type] || p.type}</span>
                        <span className="badge badge-status">{t.status[p.status] || p.status}</span>
                      </div>
                    </div>
                    <div className="post-card-body">
                      <h3 className="post-title">{lang === 'ta' ? p.titleTa : p.titleEn}</h3>
                      <div className="post-meta">
                        <span>{t.filters[p.species] || p.species}</span>
                        <span>•</span>
                        <span>{p.colours}</span>
                      </div>
                      <div className="post-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <MapPin size={13} /> {p.areaLabel.split(' / ')[lang === 'ta' ? 1 : 0] || p.areaId}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 4 }}>
                        <span className="field-hint">{t.post.lastConfirmed}: {String(p.lastConfirmedAt).slice(0, 10)}</span>
                        {p.rescuer?.verified && (
                          <span className="badge badge-verified"><ShieldCheck size={12} /> {t.common.verified}</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </section>
          )
        )}

        {view === 'map' && (
          <MapView
            posts={listing.posts}
            circles={listing.circles}
            clusters={listing.clusters}
            config={config}
            lang={lang}
            t={t}
            onSelectPost={(id) => {
              window.location.hash = `post/${id}`;
              setSelectedPostId(id);
            }}
          />
        )}

        {view === 'post' && (
          <CreatePostView
            config={config}
            user={user}
            lang={lang}
            t={t}
            onCreated={() => loadPosts()}
          />
        )}

        {view === 'inbox' && (
          <InboxView
            user={user}
            config={config}
            lang={lang}
            t={t}
            onAuthChange={(u) => setUser(u)}
          />
        )}

        {view === 'more' && (
          <MoreViews
            user={user}
            config={config}
            lang={lang}
            t={t}
            onAuthChange={(u) => setUser(u)}
          />
        )}
      </main>

      <footer className="app-footer">
        <strong>{appName}</strong> — {t.banner.noMoney} • Approximate locations only • Aligned with India’s DPDP Act 2023 principles (not legal advice).
      </footer>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" className={view === item.id ? 'active' : ''} onClick={() => setView(item.id)}>
              <Icon size={20} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {selectedPostId && (
        <PostDetailModal
          postId={selectedPostId}
          lang={lang}
          t={t}
          onClose={() => {
            setSelectedPostId(null);
            if (window.location.hash.startsWith('#post/')) {
              history.replaceState(null, '', window.location.pathname + window.location.search);
            }
          }}
          onUpdated={() => loadPosts()}
          onSelectPost={(id) => {
            window.location.hash = `post/${id}`;
            setSelectedPostId(id);
          }}
        />
      )}
    </>
  );
}
