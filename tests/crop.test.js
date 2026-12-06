import { describe, it, expect } from "vitest";
import { scaleFor, clampOffset, clampZoom, cropRect, MAX_ZOOM } from "../lib/crop.js";

describe("framing a profile photo (Zain, 7 Dec)", () => {
  const W = 4000, H = 3000, F = 260; // a landscape phone photo in a 260px frame
  it("at zoom 1 the photo just covers the frame", () => {
    expect(scaleFor(W, H, F, 1)).toBeCloseTo(F / H);
    expect(cropRect(W, H, F, 1, 0, 0)).toEqual({ sx: 500, sy: 0, size: 3000 }); // the middle square
  });
  it("can't be moved or zoomed out so the frame shows a gap", () => {
    expect(clampZoom(0.3)).toBe(1);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    const o = clampOffset(9999, 9999, W, H, F, 1);
    expect(o.y).toBe(0); // a landscape photo at zoom 1 has no room up or down
    expect(o.x).toBeCloseTo((W * (F / H) - F) / 2);
  });
  it("dragging right shows more of the left of the photo", () => {
    const left = clampOffset(9999, 0, W, H, F, 1);
    expect(cropRect(W, H, F, 1, left.x, left.y).sx).toBeCloseTo(0);
  });
  it("zooming in keeps a smaller square, still inside the photo", () => {
    const r = cropRect(W, H, F, 2, 0, 0);
    expect(r.size).toBeCloseTo(1500);
    expect(r.sx).toBeCloseTo(1250); expect(r.sy).toBeCloseTo(750);
    const far = clampOffset(-9999, -9999, W, H, F, 2), q = cropRect(W, H, F, 2, far.x, far.y);
    expect(q.sx + q.size).toBeLessThanOrEqual(W + 1e-6); expect(q.sy + q.size).toBeLessThanOrEqual(H + 1e-6);
  });
});
