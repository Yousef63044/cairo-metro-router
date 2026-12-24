/** Great-circle distance in kilometres between two WGS84 points. */
export function haversineKm(a, b) {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const dLat = lat2 - lat1;
  const dLon = (b.lon - a.lon) * toRad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Equirectangular projection scaled by the cosine of the mid latitude.
 * Accurate to well under a pixel at city scale, and it keeps the drawing
 * roughly shape-preserving, which a raw lat/lon plot does not.
 */
export function makeProjection(points, { width = 1000, padding = 34 } = {}) {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const midLat = ((minLat + maxLat) / 2) * (Math.PI / 180);
  const kx = Math.cos(midLat);
  const spanX = (maxLon - minLon) * kx || 1e-6;
  const spanY = maxLat - minLat || 1e-6;
  const inner = width - padding * 2;
  const scale = inner / spanX;
  const height = spanY * scale + padding * 2;

  const project = (p) => ({
    x: padding + (p.lon - minLon) * kx * scale,
    y: padding + (maxLat - p.lat) * scale,
  });

  return {
    project,
    width,
    height: Math.round(height),
    padding,
    bounds: { minLat, maxLat, minLon, maxLon },
    scale,
  };
}
