import React, { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';

export default function MapView({ posts, circles = [], clusters = [], config, lang, t, onSelectPost }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    let active = true;
    let mapInstance = null;

    async function initMap() {
      try {
        const maplibregl = (await import('maplibre-gl')).default;
        if (!active || !containerRef.current) return;

        const center = config?.defaultCenter || { lat: 13.0338, lng: 80.2442, zoom: 12 };
        const style = {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: [config?.mapTileUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: config?.mapTileAttribution || '© OpenStreetMap contributors',
            },
          },
          layers: [
            {
              id: 'osm-tiles',
              type: 'raster',
              source: 'osm',
              minzoom: 0,
              maxzoom: 19,
            },
          ],
        };

        mapInstance = new maplibregl.Map({
          container: containerRef.current,
          style,
          center: [center.lng, center.lat],
          zoom: center.zoom || 12,
          attributionControl: true,
        });
        mapInstance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        mapInstance.on('error', () => {
          if (active) setTileError(true);
        });

        mapInstance.on('load', () => {
          if (!active) return;
          mapInstance.addSource('lost-circles', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
          mapInstance.addLayer({
            id: 'lost-circles-fill',
            type: 'fill',
            source: 'lost-circles',
            paint: { 'fill-color': '#C8553D', 'fill-opacity': 0.14 },
          });
          mapInstance.addLayer({
            id: 'lost-circles-line',
            type: 'line',
            source: 'lost-circles',
            paint: { 'line-color': '#C8553D', 'line-width': 2, 'line-dasharray': [3, 2] },
          });
          mapRef.current = { map: mapInstance, maplibregl };
          renderData(mapInstance, maplibregl);
        });
      } catch {
        if (active) setTileError(true);
      }
    }

    function renderData(map, maplibregl) {
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      const src = map.getSource('lost-circles');
      if (src) {
        src.setData({
          type: 'FeatureCollection',
          features: circles.map((c) => ({
            type: 'Feature',
            properties: { postId: c.postId },
            geometry: c.geometry,
          })),
        });
      }

      const items = clusters.length ? clusters : posts.map((p) => ({ cluster: false, count: 1, lat: p.approxLat, lng: p.approxLng, post: p }));
      for (const item of items) {
        const el = document.createElement('button');
        el.type = 'button';
        el.style.border = '2px solid #fff';
        el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.3)';
        el.style.cursor = 'pointer';
        el.style.color = '#fff';
        el.style.fontWeight = '800';
        el.style.borderRadius = '999px';
        if (item.cluster) {
          el.textContent = String(item.count);
          el.style.width = '38px';
          el.style.height = '38px';
          el.style.background = '#0F5C4D';
          el.style.fontSize = '13px';
          el.setAttribute('aria-label', `${item.count} nearby posts`);
          el.onclick = () => map.flyTo({ center: [item.lng, item.lat], zoom: Math.min(16, map.getZoom() + 2) });
        } else {
          const p = item.post;
          el.textContent = p.type === 'lost' ? 'L' : p.type === 'found' ? 'F' : p.type === 'adoptable' ? 'A' : 'S';
          el.style.width = '34px';
          el.style.height = '34px';
          el.style.fontSize = '13px';
          el.style.background = p.type === 'lost' ? '#C8553D' : p.type === 'found' ? '#B86B00' : '#0F5C4D';
          el.title = lang === 'ta' ? p.titleTa : p.titleEn;
          el.setAttribute('aria-label', lang === 'ta' ? p.titleTa : p.titleEn);
          el.onclick = () => onSelectPost(p.id);
        }
        markersRef.current.push(new maplibregl.Marker({ element: el }).setLngLat([item.lng, item.lat]).addTo(map));
      }
    }

    initMap();
    return () => {
      active = false;
      if (mapInstance) mapInstance.remove();
      mapRef.current = null;
    };
  }, [config?.mapTileUrl]);

  useEffect(() => {
    if (!mapRef.current) return;
    const { map, maplibregl } = mapRef.current;
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const src = map.getSource('lost-circles');
    if (src) {
      src.setData({
        type: 'FeatureCollection',
        features: circles.map((c) => ({
          type: 'Feature',
          properties: { postId: c.postId },
          geometry: c.geometry,
        })),
      });
    }

    const items = clusters.length ? clusters : posts.map((p) => ({ cluster: false, count: 1, lat: p.approxLat, lng: p.approxLng, post: p }));
    for (const item of items) {
      const el = document.createElement('button');
      el.type = 'button';
      el.style.border = '2px solid #fff';
      el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.3)';
      el.style.cursor = 'pointer';
      el.style.color = '#fff';
      el.style.fontWeight = '800';
      el.style.borderRadius = '999px';
      if (item.cluster) {
        el.textContent = String(item.count);
        el.style.width = '38px';
        el.style.height = '38px';
        el.style.background = '#0F5C4D';
        el.onclick = () => map.flyTo({ center: [item.lng, item.lat], zoom: Math.min(16, map.getZoom() + 2) });
      } else {
        const p = item.post;
        el.textContent = p.type === 'lost' ? 'L' : p.type === 'found' ? 'F' : p.type === 'adoptable' ? 'A' : 'S';
        el.style.width = '34px';
        el.style.height = '34px';
        el.style.background = p.type === 'lost' ? '#C8553D' : p.type === 'found' ? '#B86B00' : '#0F5C4D';
        el.title = lang === 'ta' ? p.titleTa : p.titleEn;
        el.onclick = () => onSelectPost(p.id);
      }
      markersRef.current.push(new maplibregl.Marker({ element: el }).setLngLat([item.lng, item.lat]).addTo(map));
    }
  }, [posts, circles, clusters, lang]);

  return (
    <div>
      <div className="info-banner">
        <span>
          {t.post.approxArea} • L = {t.filters.lost} • F = {t.filters.found} • A = {t.filters.adoptable}
        </span>
      </div>
      <div className="map-shell">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        {tileError && (
          <div style={{ position: 'absolute', top: 8, left: 8, right: 8, background: 'rgba(255,243,230,0.95)', padding: '6px 10px', borderRadius: 8, fontSize: '0.8rem', border: '1px solid #e5b887' }}>
            {lang === 'ta'
              ? 'வரைபட படங்கள் தற்போது ஏற்றப்படவில்லை. கீழே உள்ள பகுதி பட்டியலைப் பயன்படுத்தலாம்.'
              : 'Map tiles could not load on this connection. You can still tap any approximate area below.'}
          </div>
        )}
      </div>
      <div className="panel" style={{ marginTop: 12 }}>
        <h3>{lang === 'ta' ? 'அருகிலுள்ள பதிவுகள் (தோராயமான பகுதி)' : 'Nearby listings (approximate area)'}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
          {posts.slice(0, 12).map((p) => (
            <button key={p.id} type="button" className="btn btn-secondary btn-sm" style={{ justifyContent: 'space-between', width: '100%' }} onClick={() => onSelectPost(p.id)}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lang === 'ta' ? p.titleTa : p.titleEn}</span>
              <span className={`badge badge-${p.type}`}>{p.type[0].toUpperCase()}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
