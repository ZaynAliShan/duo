/** The maths behind cropping a profile photo into a circle (Zain, 7 Dec): the photo always covers the frame,
 *  you can move it and zoom in, and what's inside the frame is what's saved. Pure, so it's tested on its own. */

export const MAX_ZOOM = 4;

/** How big the photo is drawn: just covering a `frame`-pixel square at zoom 1. */
export const scaleFor = (w, h, frame, zoom) => Math.max(frame / w, frame / h) * zoom;

/** Keep the photo covering the frame: the centre can move at most half the overhang each way. */
export function clampOffset(x, y, w, h, frame, zoom) {
  const s = scaleFor(w, h, frame, zoom);
  const mx = Math.max(0, (w * s - frame) / 2), my = Math.max(0, (h * s - frame) / 2);
  return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
}

export const clampZoom = (z) => Math.min(MAX_ZOOM, Math.max(1, z));

/** The square of the original photo (in its own pixels) that sits inside the frame. */
export function cropRect(w, h, frame, zoom, x, y) {
  const s = scaleFor(w, h, frame, zoom);
  const size = frame / s;
  const cx = w / 2 - x / s, cy = h / 2 - y / s;
  const sx = Math.min(w - size, Math.max(0, cx - size / 2));
  const sy = Math.min(h - size, Math.max(0, cy - size / 2));
  return { sx, sy, size };
}
