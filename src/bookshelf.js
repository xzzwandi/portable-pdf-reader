import { createPdfThumbnailCache } from "./pdf-thumbnails.js?v=124";

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function shelfTitle(name) {
  const full = String(name || "").trim();
  return full.replace(/\.(pdf|epub)$/i, "").trim() || full || "未命名";
}

export function shelfPosition(format, progress = {}, chapter = "") {
  const page = Number.isFinite(progress?.page) ? Math.max(1, Math.trunc(progress.page)) : 1;
  if (format === "epub") {
    const percent = Math.round(Math.max(0, Math.min(1, Number.isFinite(progress?.epubProgress) ? progress.epubProgress : 0)) * 100);
    return { label: chapter ? `第 ${page} 章 · ${chapter}` : `第 ${page} 章`, percent };
  }
  const count = Number.isFinite(progress?.pageCount) ? Math.trunc(progress.pageCount) : 0;
  return count >= page
    ? { label: `第 ${page} / ${count} 页`, percent: Math.round(page * 100 / count) }
    : { label: `第 ${page} 页`, percent: null };
}

function action(id, kind, label) {
  const button = element("button", "library-" + kind, label);
  button.type = "button";
  button.dataset.libraryAction = kind;
  button.dataset.documentId = id;
  return button;
}

export function createShelfRow({ record, name, format, progress, chapter, featured, encrypted, size }) {
  const item = element("article", "library-item");
  item.dataset.documentId = record.id;
  item.dataset.featured = String(featured);
  const open = action(record.id, "open");
  const cover = element("span", "book-cover");
  cover.setAttribute("aria-hidden", "true");
  const hue = Array.from(record.id).reduce((hash, ch) => (hash * 31 + ch.codePointAt(0)) >>> 0, 0);
  cover.dataset.cloth = ["pine", "slate", "clay", "ochre"][hue % 4];
  const spine = element("span", "book-cover-title");
  cover.append(spine);
  const copy = element("span", "library-copy");
  const title = element("span", "library-name");
  const position = shelfPosition(format, progress, chapter);
  const meta = element("span", "library-meta", position.label);
  copy.append(element("span", "library-recent-label", "最近在读"), title, meta);
  if (position.percent !== null) {
    const meter = element("span", "library-meter");
    const bar = element("progress", "");
    bar.max = 100;
    bar.value = position.percent;
    bar.setAttribute("aria-label", "阅读进度");
    meter.append(bar, element("span", "", position.percent + "%"));
    copy.append(meter);
  }
  copy.append(element("span", "library-file-info", [format.toUpperCase(), size, encrypted ? "已加密" : ""].filter(Boolean).join(" · ")),
    element("span", "library-resume", "继续阅读 →"));
  open.append(cover, copy);
  const menu = element("details", "library-menu");
  const summary = element("summary", "library-more", "⋯");
  const actions = element("div", "library-actions");
  actions.append(action(record.id, "export", "导出"), action(record.id, "delete", "删除"));
  menu.append(summary, actions);
  item.append(open, menu);
  function setName(value) {
    const display = shelfTitle(value);
    title.textContent = display;
    spine.textContent = Array.from(display).slice(0, featured ? 8 : 3).join("");
    item.dataset.search = String(value).normalize("NFKC").toLocaleLowerCase();
    summary.setAttribute("aria-label", "管理《" + display + "》");
  }
  setName(name);
  return { item, setName, cover };
}

export function filterShelf(list, empty, query) {
  const term = query.normalize("NFKC").trim().toLocaleLowerCase();
  list.classList.toggle("is-searching", Boolean(term));
  let matches = 0;
  for (const row of list.querySelectorAll(".library-item")) {
    row.hidden = Boolean(term) && !row.dataset.search.includes(term);
    if (!row.hidden) matches++;
  }
  const heading = list.querySelector(".library-list-heading");
  if (heading) {
    heading.hidden = term ? !matches : matches <= 1;
    heading.textContent = term ? "搜索结果 · " + matches + " 本" : "架上其他书 · " + (matches - 1) + " 本";
  }
  empty.hidden = matches > 0;
  if (!matches) empty.textContent = term ? "没有找到这本书，试试其他书名。" : "书架还是空的。打开一本 PDF 或 EPUB 就能开始阅读。";
}

const pdfCover = createPdfThumbnailCache({ maxDimension: 216, cacheLimit: 1, timeoutMs: 5000 });
export function cancelCoverWork() { pdfCover.clear(); }

function jpeg(canvas) {
  return new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.78));
}

export async function makeBookCover(pdf, book) {
  if (pdf) {
    pdfCover.setDocument(pdf);
    let blob = null;
    await pdfCover.request([1], { onThumbnail: (_n, canvas) => { blob = jpeg(canvas); } });
    return blob;
  }
  const url = await book?.coverUrl?.();
  if (!url || !/^(?:blob:|data:image\/)/i.test(url)) return null;
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) return null;
  const scale = Math.min(1, 216 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  try {
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await jpeg(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
