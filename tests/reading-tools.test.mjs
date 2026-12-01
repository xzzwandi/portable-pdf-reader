import assert from "node:assert/strict";
import test from "node:test";
import { epubAppearance, epubPaper } from "../src/epub-appearance.js";
import { findPdfContentBounds, remapPdfPoint, FULL_PAGE } from "../src/pdf-margins.js";
import { shelfTitle, shelfPosition } from "../src/bookshelf.js";

function sample(width, height, marks) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const [left, top, right, bottom, shade] of marks) {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const i = (y * width + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = shade;
    }
  }
  return findPdfContentBounds(pixels, width, height);
}

test("paper follows system appearance and existing books get valid reading defaults", () => {
  assert.deepEqual(epubAppearance({ size: 10000, paper: "invalid", spacing: "toString" }), epubAppearance());
  assert.deepEqual(epubAppearance({ size: 24, paper: "night", spacing: "loose" }), { size: 24, paper: "night", spacing: "loose" });
  assert.equal(epubPaper("system", true), "night");
  assert.equal(epubPaper("system", false), "day");
  assert.equal(epubPaper("warm", true), "warm");
});

test("automatic PDF margins retain pale ink, isolated folios, and padding on asymmetric pages", () => {
  const bounds = sample(200, 300, [[60, 70, 155, 205, 30], [26, 45, 31, 50, 238], [185, 277, 186, 279, 80]]);
  assert.ok(bounds.left > 0 && bounds.left < 26 / 200);
  assert.ok(bounds.top > 0 && bounds.top < 45 / 300);
  assert.ok(bounds.right < 1 && bounds.right > 186 / 200);
  assert.ok(bounds.bottom < 1 && bounds.bottom > 279 / 300);
  assert.deepEqual(sample(100, 100, []), FULL_PAGE);
  assert.deepEqual(sample(100, 100, [[0, 0, 100, 100, 10]]), FULL_PAGE);
});

test("a PDF reading point round-trips through crop and original coordinates", () => {
  const bounds = { left: 0.14, top: 0.07, right: 0.8, bottom: 0.85 };
  const cropped = remapPdfPoint(0.42, 0.67, FULL_PAGE, bounds);
  const original = remapPdfPoint(cropped.xRatio, cropped.yRatio, bounds, FULL_PAGE);
  assert.ok(Math.abs(original.xRatio - 0.42) < 1e-8 && Math.abs(original.yRatio - 0.67) < 1e-8);
  assert.deepEqual(remapPdfPoint(0, 1, FULL_PAGE, bounds), { xRatio: 0, yRatio: 1 });
});

test("shelf positions support old progress without totals and real per-format labels", () => {
  assert.equal(shelfTitle("远山.修订版.EPUB"), "远山.修订版");
  assert.deepEqual(shelfPosition("pdf", null), { label: "第 1 页", percent: null });
  assert.deepEqual(shelfPosition("epub", { page: Infinity, epubProgress: NaN }), { label: "第 1 章", percent: 0 });
  assert.deepEqual(shelfPosition("pdf", { page: 17 }), { label: "第 17 页", percent: null });
  assert.deepEqual(shelfPosition("pdf", { page: 17, pageCount: 68 }), { label: "第 17 / 68 页", percent: 25 });
  assert.deepEqual(shelfPosition("epub", { page: 3, epubProgress: 0.61 }, "远山"), { label: "第 3 章 · 远山", percent: 61 });
});
