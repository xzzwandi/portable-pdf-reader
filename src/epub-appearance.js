export const EPUB_FONT_SIZES = [14, 16, 18, 20, 22, 24, 26, 28];
const lineHeights = { compact: 1.5, standard: 1.75, loose: 2.05 };

export function epubAppearance(value) {
  return {
    size: EPUB_FONT_SIZES.includes(value?.size) ? value.size : 18,
    spacing: Object.hasOwn(lineHeights, value?.spacing) ? value.spacing : "standard",
    paper: ["system", "warm", "night"].includes(value?.paper) ? value.paper : "system",
  };
}

export function epubPaper(paper, darkSystem) {
  return paper === "system" ? (darkSystem ? "night" : "day") : paper;
}

export function styleEpubPage(doc, appearance, paper, fixedLayout = false) {
  if (!doc?.head || !doc.body) return;
  let style = doc.getElementById("portable-reader-appearance");
  if (!style) {
    style = doc.createElement("style");
    style.id = "portable-reader-appearance";
    // Keep the spine's body tree intact. Saved CFIs use its original node indices.
    style.textContent = `
      html[data-reader-paper="day"] { --sheet: #fffefa; --print: #26332b; --link: #225c50; color-scheme: light; }
      html[data-reader-paper="warm"] { --sheet: #f5ead2; --print: #443827; --link: #60502e; color-scheme: light; }
      html[data-reader-paper="night"] { --sheet: #202724; --print: #dce2d7; --link: #a9d9be; color-scheme: dark; }
      html[data-reader-paper], html[data-reader-paper] body {
        background-color: var(--sheet) !important; color: var(--print) !important;
      }
      html[data-reader-reflow], html[data-reader-reflow] body {
        font-size: var(--reader-type-size) !important; line-height: var(--reader-leading) !important;
      }
      html[data-reader-reflow] :is(p, li, blockquote, dd, dt) {
        font-size: 1rem !important; line-height: var(--reader-leading) !important;
      }
      html[data-reader-reflow] :is(p, li, blockquote, dd) span {
        font-size: inherit !important; line-height: inherit !important;
      }
      html[data-reader-reflow][data-reader-paper="night"] :is(main, article, section, div, p, blockquote, span, li, td, th, pre, h1, h2, h3, h4, h5, h6) {
        color: var(--print) !important; background-color: transparent !important;
      }
      html[data-reader-reflow][data-reader-paper="night"] a,
      html[data-reader-reflow][data-reader-paper="night"] a span { color: var(--link) !important; }
    `;
    doc.head.append(style);
  }
  const html = doc.documentElement;
  html.dataset.readerPaper = paper;
  html.toggleAttribute("data-reader-reflow", !fixedLayout);
  html.style.setProperty("--reader-type-size", appearance.size + "px");
  html.style.setProperty("--reader-leading", String(lineHeights[appearance.spacing]));
}
