const SAMPLE_EDGE = 640;
export const FULL_PAGE = Object.freeze({ left: 0, top: 0, right: 1, bottom: 1 });

// Coordinates are normalized in the rotated, original page. Count all visible ink,
// including figures, folios and isolated annotations, and leave a guard band.
export function findPdfContentBounds(pixels, width, height) {
  let left = width, top = height, right = -1, bottom = -1, ink = 0;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (pixels[i + 3] === 0 || Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= 246) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
      ink++;
    }
  }
  if (ink < 12 || Math.min(width, height) < 16) return FULL_PAGE;
  const guard = Math.max(4, Math.ceil(Math.min(width, height) * 0.024));
  const margin = (blank, extent) => {
    const fraction = (blank - guard) / extent;
    return fraction < 0.015 ? 0 : Math.min(fraction, 0.32);
  };
  return {
    left: margin(left, width), top: margin(top, height),
    right: 1 - margin(width - right - 1, width), bottom: 1 - margin(height - bottom - 1, height),
  };
}

export function croppedPdfViewport(page, bounds, fitWidth, zoom) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(0.2, Math.min(4, fitWidth * zoom / (base.width * (bounds.right - bounds.left))));
  if (bounds.left === 0 && bounds.top === 0 && bounds.right === 1 && bounds.bottom === 1) {
    return page.getViewport({ scale });
  }
  const a = base.convertToPdfPoint(base.width * bounds.left, base.height * bounds.top);
  const b = base.convertToPdfPoint(base.width * bounds.right, base.height * bounds.bottom);
  // clone() computes the transform *and* rawDims from this private viewport's box.
  // Both the bitmap and the PDF.js text layer therefore share the same coordinates.
  base.viewBox = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  return base.clone({ scale });
}

export function remapPdfPoint(x, y, from, to) {
  const axis = (ratio, start, end, nextStart, nextEnd) =>
    Math.max(0, Math.min(1, (start + ratio * (end - start) - nextStart) / (nextEnd - nextStart)));
  return { xRatio: axis(x, from.left, from.right, to.left, to.right), yRatio: axis(y, from.top, from.bottom, to.top, to.bottom) };
}

export function createPdfMarginCache() {
  const measured = new WeakMap();
  const pending = new Map();
  function get(page) { return measured.get(page) || FULL_PAGE; }

  async function scan(page, job) {
    const canvas = document.createElement("canvas");
    let timeout;
    try {
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SAMPLE_EDGE / Math.max(base.width, base.height) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      job.task = page.render({ canvasContext: ctx, viewport, background: "#fff" });
      const stop = new Promise((_, reject) => {
        job.stop = () => reject(new Error("Margin measurement stopped"));
        timeout = setTimeout(job.stop, 6000);
      });
      await Promise.race([job.task.promise, stop]);
      if (pending.get(page) === job) {
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        measured.set(page, findPdfContentBounds(image.data, image.width, image.height));
      }
    } catch {
      try { job.task?.cancel(); } catch { /* The document may already be closed. */ }
      // A failed approximation must never prevent ordinary page rendering.
      if (pending.get(page) === job) measured.set(page, FULL_PAGE);
    } finally {
      clearTimeout(timeout);
      canvas.width = canvas.height = 0;
      if (pending.get(page) === job) pending.delete(page);
    }
    return get(page);
  }
  function measure(page) {
    if (measured.has(page)) return Promise.resolve(get(page));
    if (pending.has(page)) return pending.get(page).promise;
    const job = {};
    pending.set(page, job);
    job.promise = scan(page, job);
    return job.promise;
  }
  function cancel() {
    for (const job of pending.values()) job.stop?.();
    pending.clear();
  }
  return { get, measure, cancel };
}
