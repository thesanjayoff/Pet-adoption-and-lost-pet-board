/**
 * Reusable Map Posts & Geo Clustering Module
 * - Haversine distance
 * - Approximate radius circles for lost/found/community posts
 * - Lightweight grid clustering suitable for low-end Android devices
 */
import { POLICY } from '../config.js';

const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  return haversineMeters(lat1, lng1, lat2, lng2) / 1000;
}

export function defaultRadiusForType(type) {
  if (type === 'lost') return POLICY.LOST_DEFAULT_RADIUS_M;
  if (type === 'found') return POLICY.FOUND_DEFAULT_RADIUS_M;
  if (type === 'community') return POLICY.COMMUNITY_RADIUS_M;
  return 500;
}

export function filterByRadius(items, centerLat, centerLng, maxKm) {
  const r = Number(maxKm);
  if (!Number.isFinite(centerLat) || !Number.isFinite(centerLng) || !Number.isFinite(r) || r <= 0) {
    return items;
  }
  return items
    .map((item) => ({
      ...item,
      distanceKm: Number(haversineKm(centerLat, centerLng, item.approxLat, item.approxLng).toFixed(2)),
    }))
    .filter((item) => item.distanceKm <= r)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Cluster posts on a zoom-scaled grid so low-end phones render fewer markers.
 */
export function clusterPosts(posts, zoom = 13) {
  const z = Math.max(8, Math.min(18, Number(zoom) || 13));
  // At zoom >= 15 show individual approximate markers
  if (z >= 15) {
    return posts.map((p) => ({
      cluster: false,
      count: 1,
      lat: p.approxLat,
      lng: p.approxLng,
      post: p,
    }));
  }
  const cellDeg = 0.08 / 2 ** (z - 10);
  const groups = new Map();
  for (const post of posts) {
    if (!Number.isFinite(post.approxLat) || !Number.isFinite(post.approxLng)) continue;
    const gx = Math.floor(post.approxLat / cellDeg);
    const gy = Math.floor(post.approxLng / cellDeg);
    const key = `${gx}:${gy}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(post);
  }
  const out = [];
  for (const [, list] of groups) {
    if (list.length === 1) {
      out.push({
        cluster: false,
        count: 1,
        lat: list[0].approxLat,
        lng: list[0].approxLng,
        post: list[0],
      });
    } else {
      const avgLat = list.reduce((s, p) => s + p.approxLat, 0) / list.length;
      const avgLng = list.reduce((s, p) => s + p.approxLng, 0) / list.length;
      const typeCounts = {};
      for (const p of list) typeCounts[p.type] = (typeCounts[p.type] || 0) + 1;
      out.push({
        cluster: true,
        count: list.length,
        lat: Number(avgLat.toFixed(4)),
        lng: Number(avgLng.toFixed(4)),
        typeCounts,
        areaId: list[0].areaId,
        posts: list.map((p) => p.id),
      });
    }
  }
  return out;
}

/**
 * Generate a 32-point GeoJSON Polygon approximating a circle around a rounded coordinate.
 */
export function circlePolygonGeoJSON(lat, lng, radiusMeters = 1000, steps = 32) {
  const coords = [];
  const latDeg = radiusMeters / 111320;
  const lngDeg = radiusMeters / (111320 * Math.cos(toRad(lat)));
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    coords.push([
      Number((lng + Math.cos(theta) * lngDeg).toFixed(5)),
      Number((lat + Math.sin(theta) * latDeg).toFixed(5)),
    ]);
  }
  return {
    type: 'Polygon',
    coordinates: [coords],
  };
}
