// Appended to the local browser-test build to exercise the same reader and storage code.
import { setPdfSourceMetricHandler } from "./src/pdf-sources.js?v=124";

function createSelfTestPdfBytes(label, pageCount = 3, fillerBytes = 0, blankPages = [], pageSizes = [], pageSpecs = []) {
  const encoder = new TextEncoder();
  const safeLabel = String(label).replace(/[()\\]/g, "\\$&");
  const objects = [];
  const fontObjectId = 3;
  const pageObjectIds = [];

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[fontObjectId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const pageObjectId = 4 + pageIndex * 2;
    const contentObjectId = pageObjectId + 1;
    const height = pageSizes[pageIndex % pageSizes.length] || 180;
    const spec = pageSpecs[pageIndex];
    const content = spec?.stream ?? (blankPages.includes(pageIndex + 1) ? "" : pageSizes.length
      ? Array.from({ length: Math.max(1, Math.floor(height / 90)) }, (_, line) =>
          `0 0 0 rg 24 ${height - 70 - line * 90} 250 7 re f BT /F1 16 Tf 24 ${height - 45 - line * 90} Td (${safeLabel} page ${pageIndex + 1} line ${line + 1}) Tj ET`).join("\n")
      : `0 0 0 rg 36 82 220 12 re f BT /F1 22 Tf 36 120 Td (${safeLabel} page ${pageIndex + 1}) Tj ET`);

    pageObjectIds.push(pageObjectId);
    objects[pageObjectId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [${spec?.box || "0 0 320 " + height}] /Rotate ${spec?.rotate || 0} ` +
      `/Resources << /Font << /F1 ${fontObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>`;
    objects[contentObjectId] = `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`;
  }

  if (fillerBytes > 0) {
    const filler = "0".repeat(Math.max(0, Math.floor(fillerBytes)));
    objects[objects.length] = `<< /Length ${filler.length} >>\nstream\n${filler}\nendstream`;
  }

  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];

  for (let objectId = 1; objectId < objects.length; objectId += 1) {
    offsets[objectId] = encoder.encode(pdf).length;
    pdf += `${objectId} 0 obj\n${objects[objectId]}\nendobj\n`;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;

  for (let objectId = 1; objectId < objects.length; objectId += 1) {
    pdf += `${String(offsets[objectId]).padStart(10, "0")} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}

function createSelfTestPdfRecord(id, name, pageCount = 3, fillerBytes = 0, blankPages = [], pageSizes = []) {
  const bytes = createSelfTestPdfBytes(name, pageCount, fillerBytes, blankPages, pageSizes);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const now = Date.now();

  return {
    id,
    blob,
    format: DOCUMENT_FORMATS.PDF,
    lastOpenedAt: now,
    name,
    size: blob.size,
    type: "application/pdf",
    updatedAt: now,
  };
}

function updateSelfTestResult(status, detail = "") {
  window.__portableReaderSelfTestResult = {
    detail,
    metrics: window.__portableReaderSelfTestMetrics || {},
    status,
    updatedAt: Date.now(),
  };
}

function getSelfTestRenderedCanvas() {
  if (isScrollMode()) {
    return (
      els.continuousPages.querySelector('.page-shell[data-rendered="true"] canvas') ||
      els.continuousPages.querySelector("canvas")
    );
  }

  return els.canvas;
}

function assertSelfTestPdfRendered(label, { requireNonBlank = false } = {}) {
  const canvas = getSelfTestRenderedCanvas();

  if (!pdfDoc || !canvas?.width || !canvas?.height) {
    throw new Error(`${label} did not render a PDF page; status=${getStatusText() || ""}`);
  }

  if (requireNonBlank && isCanvasLikelyBlank(canvas)) {
    throw new Error(`${label} rendered a blank PDF canvas; status=${getStatusText() || ""}`);
  }
}

async function waitForSelfTestPdfRendered(label, { requireNonBlank = false } = {}) {
  let lastError = null;

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      assertSelfTestPdfRendered(label, { requireNonBlank });
      return;
    } catch (error) {
      lastError = error;
    }

    if (/失败|打不开|不可用/.test(getStatusText() || "")) {
      throw lastError;
    }

    await wait(125);
  }

  throw lastError || new Error(`${label} did not render a PDF page; status=${getStatusText() || ""}`);
}

async function openSelfTestRecord(record, options, label) {
  const timeoutMs = 20_000;
  const timeout = wait(timeoutMs).then(() => {
    throw new Error(`${label} timed out after ${timeoutMs}ms; status=${getStatusText() || ""}`);
  });

  const opened = await Promise.race([openDocumentRecord(record, options), timeout]);

  if (opened !== true) {
    throw new Error(`${label} did not open; status=${getStatusText() || ""}`);
  }

  await waitForSelfTestPdfRendered(label);

  if (/失败|打不开|不可用/.test(getStatusText() || "")) {
    throw new Error(`${label} ended with status=${getStatusText()}`);
  }
}

async function waitForSelfTestRecordVisible(record, label, { requireNonBlank = false } = {}) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await wait(250);

    if (state.documentId === record.id && pdfDoc) {
      await waitForSelfTestPdfRendered(label, { requireNonBlank });
      return;
    }

    if (/失败|打不开|不可用/.test(getStatusText() || "")) {
      throw new Error(`${label} failed with status=${getStatusText()}`);
    }
  }

  throw new Error(`${label} did not become visible; status=${getStatusText() || ""}`);
}

async function waitForSelfTestScrollMode(label) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await wait(250);

    if (isScrollMode()) {
      await waitForNextFrame();
      assertSelfTestPdfRendered(label, { requireNonBlank: true });
      return;
    }

    if (/失败|打不开|不可用/.test(getStatusText() || "")) {
      throw new Error(`${label} failed with status=${getStatusText()}`);
    }
  }

  throw new Error(`${label} did not restore scroll mode; status=${getStatusText() || ""}`);
}

async function clickSelfTestLibraryRecord(record, label) {
  await openLibrary();
  const button = Array.from(
    els.libraryList.querySelectorAll('button[data-library-action="open"]'),
  ).find((candidate) => candidate.dataset.documentId === record.id);

  if (!button) {
    throw new Error(`${label} library button was not rendered.`);
  }

  button.click();
  await waitForSelfTestRecordVisible(record, label, { requireNonBlank: true });
}

async function runEncryptedSwitchSelfTest() {
  const password = "portable-reader-selftest";
  const encryptedId = `${DOCUMENT_ID_PREFIX}selftest-encrypted-switch`;
  const otherId = `${DOCUMENT_ID_PREFIX}selftest-other-switch`;

  updateSelfTestResult("running", "prepare");
  window.__portableReaderSelfTestMetrics = {};
  setSessionPassword(password);
  showStatus("自测：准备测试文件...", true);
  await deleteStoredDocument(encryptedId).catch(() => {});
  await deleteStoredDocument(otherId).catch(() => {});
  deleteDocumentProgress(encryptedId);
  deleteDocumentProgress(otherId);

  const targetPlainRecord = createSelfTestPdfRecord(
    encryptedId,
    "selftest encrypted",
    4,
    PDF_RANGE_CHUNK_SIZE + 180_000,
  );
  const otherRecord = createSelfTestPdfRecord(otherId, "selftest other", 2);
  const encryptedRecord = await encryptDocumentRecord(targetPlainRecord, password);
  const backupBlob = await createStoredEncryptedBackupBlob(encryptedRecord);
  const backupFile =
    typeof File === "undefined"
      ? backupBlob
      : new File([backupBlob], "selftest-target.pprenc", { type: "application/octet-stream" });

  updateSelfTestResult("running", "import encrypted backup");
  showStatus("自测：导入加密备份...", true);
  const backupRecord = await parseEncryptedBackupFile(backupFile);
  const importedRecord = await importEncryptedBackupRecordWithCurrentPassword(backupRecord);

  updateSelfTestResult("running", "open imported encrypted PDF");
  showStatus("自测：打开导入后的加密 PDF...", true);
  await openSelfTestRecord(importedRecord, { resetProgress: true }, "open imported encrypted PDF");
  state.mode = READ_MODES.SCROLL;
  state.page = 4;
  state.scrollPage = 4;
  state.scrollOffsetRatio = 0.25;
  saveReaderState();

  await putStoredDocument(otherRecord);
  updateSelfTestResult("running", "open other PDF");
  showStatus("自测：切换到另一个 PDF...", true);
  await openSelfTestRecord(otherRecord, { resetProgress: true }, "open other PDF");

  const storedEncryptedRecord = await getStoredDocument(encryptedId);
  const rawStoredEncryptedRecord = await withStore(
    "readonly",
    (store) => requestToPromise(store.get(encryptedId)),
  );

  if (!hasStoredDocumentPayload(storedEncryptedRecord)) {
    throw new Error("Stored encrypted self-test record is missing.");
  }

  if (rawStoredEncryptedRecord?.blob instanceof Blob) {
    throw new Error("Imported encrypted self-test record was stored as a live Blob.");
  }

  const storedBlobBytesLength = getStoredBlobBytesLength(rawStoredEncryptedRecord?.blobBytes);

  if (storedBlobBytesLength) {
    throw new Error("Imported encrypted self-test record still uses whole-file byte storage.");
  }

  if (
    !isEncryptedRecordStoredInChunks(storedEncryptedRecord) ||
    !isEncryptedRecordStoredInChunks(rawStoredEncryptedRecord)
  ) {
    throw new Error("Imported encrypted self-test record is missing chunked storage metadata.");
  }

  const expectedEncryptedPayloadSize = getExpectedEncryptedPayloadSize(storedEncryptedRecord);
  const storedChunkCount = await countStoredDocumentChunks(storedEncryptedRecord);

  if (storedChunkCount !== storedEncryptedRecord.encryptedChunkStorage.chunkCount) {
    throw new Error("Imported encrypted self-test chunk count does not match metadata.");
  }

  if (storedChunkCount < 2) {
    throw new Error("Imported encrypted self-test did not create multiple storage chunks.");
  }

  if (
    getEncryptedPayloadOffset(storedEncryptedRecord) !== 0 ||
    Number.isFinite(storedEncryptedRecord.encryptedPayloadSize) ||
    getEncryptedPayloadSize(storedEncryptedRecord) !== expectedEncryptedPayloadSize ||
    storedEncryptedRecord.encryptedChunkStorage.payloadSize !== expectedEncryptedPayloadSize
  ) {
    throw new Error("Imported encrypted self-test record was not saved as a payload-only library record.");
  }

  const firstStoredChunk = new Uint8Array(await readStoredDocumentChunkBytes(storedEncryptedRecord, 0));
  const storedPrefix = new TextDecoder().decode(
    firstStoredChunk.subarray(0, ENCRYPTED_BACKUP_MAGIC.length),
  );

  if (storedPrefix === ENCRYPTED_BACKUP_MAGIC) {
    throw new Error("Imported encrypted self-test record still contains backup container bytes.");
  }

  updateSelfTestResult("running", "export decrypted original PDF");
  showStatus("自测：导出未加密原文件...", true);
  const plainExport = await createPlainDocumentExport(storedEncryptedRecord);
  const [expectedPlainHash, exportedPlainHash] = await Promise.all([
    window.crypto.subtle.digest("SHA-256", await targetPlainRecord.blob.arrayBuffer()),
    window.crypto.subtle.digest("SHA-256", await plainExport.blob.arrayBuffer()),
  ]);

  if (
    plainExport.fileName !== targetPlainRecord.name ||
    plainExport.blob.type !== targetPlainRecord.type ||
    plainExport.blob.size !== targetPlainRecord.blob.size ||
    bytesToHex(new Uint8Array(exportedPlainHash)) !== bytesToHex(new Uint8Array(expectedPlainHash))
  ) {
    throw new Error("Decrypted self-test export does not match the original PDF.");
  }

  updateSelfTestResult("running", "export stored encrypted PDF");
  showStatus("自测：导出分块存储的加密 PDF...", true);
  const exportedBackupBlob = await createStoredEncryptedBackupBlob(storedEncryptedRecord);
  const exportedBackupRecord = await parseEncryptedBackupFile(exportedBackupBlob);
  await verifyEncryptedBackupRecord(exportedBackupRecord, password);

  if (getEncryptedPayloadSize(exportedBackupRecord) !== expectedEncryptedPayloadSize) {
    throw new Error("Exported encrypted self-test backup payload size does not match storage metadata.");
  }

  updateSelfTestResult("running", "reopen encrypted PDF after switching");
  showStatus("自测：从书架重新打开加密 PDF...", true);
  await openSelfTestRecord(storedEncryptedRecord, {}, "reopen encrypted PDF after switching");
  await waitForSelfTestScrollMode("reopen encrypted PDF restored continuous mode");
  const metrics = window.__portableReaderSelfTestMetrics || {};

  if ((metrics.pdfRangeRequests || 0) < 1) {
    throw new Error("Self-test did not exercise PDF range requests.");
  }

  if ((metrics.encryptedChunkReads || 0) < 2) {
    throw new Error("Self-test did not read multiple encrypted chunks.");
  }

  updateSelfTestResult("passed", "encrypted PDF reopened after switching");
  showStatus("自测通过：加密 PDF 切换后可重新打开。");
  console.info("Encrypted switch self-test passed.");
}

async function rapidOpenSelfTestRecords(records, count, delayMs) {
  const opens = [];

  for (let index = 0; index < count; index += 1) {
    const record = records[index % records.length];
    const label = `rapid open ${index + 1}`;
    const open = Promise.race([
      openDocumentRecord(record, { resetProgress: true }),
      wait(25_000).then(() => {
        throw new Error(`${label} timed out after 25000ms; status=${getStatusText() || ""}`);
      }),
    ]).catch((error) => error);

    opens.push(open);
    await wait(delayMs);
  }

  await Promise.allSettled(opens);
}

async function runRapidSwitchSelfTest() {
  const firstId = `${DOCUMENT_ID_PREFIX}selftest-rapid-a`;
  const secondId = `${DOCUMENT_ID_PREFIX}selftest-rapid-b`;

  updateSelfTestResult("running", "prepare rapid switch PDFs");
  window.__portableReaderSelfTestMetrics = {};
  showStatus("自测：准备快速切换 PDF...", true);
  await deleteStoredDocument(firstId).catch(() => {});
  await deleteStoredDocument(secondId).catch(() => {});
  deleteDocumentProgress(firstId);
  deleteDocumentProgress(secondId);

  const firstRecord = createSelfTestPdfRecord(firstId, "rapid switch a", 8, PDF_RANGE_CHUNK_SIZE * 4);
  const secondRecord = createSelfTestPdfRecord(secondId, "rapid switch b", 9, PDF_RANGE_CHUNK_SIZE * 5);

  await putStoredDocument(firstRecord);
  await putStoredDocument(secondRecord);

  updateSelfTestResult("running", "library click open");
  showStatus("自测：点击书架文件...", true);
  state.mode = READ_MODES.PAGED;
  await clickSelfTestLibraryRecord(firstRecord, "library click PDF");

  updateSelfTestResult("running", "rapid switch paged mode");
  showStatus("自测：分页模式快速切换...", true);
  state.mode = READ_MODES.PAGED;
  await rapidOpenSelfTestRecords([firstRecord, secondRecord], 8, 45);
  await openSelfTestRecord(secondRecord, { resetProgress: true }, "rapid paged final PDF");
  assertSelfTestPdfRendered("rapid paged final PDF", { requireNonBlank: true });

  updateSelfTestResult("running", "rapid switch scroll mode");
  showStatus("自测：连续模式快速切换...", true);
  state.mode = READ_MODES.SCROLL;
  await rapidOpenSelfTestRecords([secondRecord, firstRecord], 8, 45);
  await openSelfTestRecord(firstRecord, { resetProgress: true }, "rapid scroll final PDF");
  assertSelfTestPdfRendered("rapid scroll final PDF", { requireNonBlank: true });

  updateSelfTestResult("passed", "rapid PDF switching rendered visible pages");
  showStatus("自测通过：快速切换 PDF 后可正常渲染。");
  console.info("Rapid PDF switch self-test passed.");
}

async function runContinuousWindowSelfTest() {
  const documentId = `${DOCUMENT_ID_PREFIX}selftest-continuous-window`;
  const targetPage = 110;

  updateSelfTestResult("running", "prepare long PDF");
  window.__portableReaderSelfTestMetrics = {};
  showStatus("自测：准备长 PDF 窗口化渲染...", true);
  await deleteStoredDocument(documentId).catch(() => {});
  deleteDocumentProgress(documentId);

  const record = createSelfTestPdfRecord(documentId, "continuous window", 120);
  await putStoredDocument(record);
  state.mode = READ_MODES.PAGED;
  await openSelfTestRecord(record, { resetProgress: true }, "continuous window PDF");

  state.mode = READ_MODES.SCROLL;
  state.page = 1;
  state.scrollPage = 1;
  await renderContinuousDocument(1, { behavior: "auto", restoreScroll: false });

  const maxDomPages = getContinuousDomWindowPageCount();
  const initialShellCount = els.continuousPages.querySelectorAll(".page-shell").length;

  if (initialShellCount > maxDomPages || initialShellCount >= pdfDoc.numPages) {
    throw new Error(`Continuous DOM window created ${initialShellCount} shells for ${pdfDoc.numPages} pages.`);
  }

  updateSelfTestResult("running", "jump inside virtualized PDF");
  await scrollToContinuousPage(targetPage, { behavior: "auto" });
  await renderContinuousPage(targetPage, renderToken, {
    force: true,
    throwOnError: true,
  });
  let targetShell = null;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    targetShell = getContinuousShellByPageNumber(targetPage);

    if (targetShell?.dataset.rendered === "true") {
      break;
    }

    await wait(100);
  }

  const finalShellCount = els.continuousPages.querySelectorAll(".page-shell").length;

  if (targetShell?.dataset.rendered !== "true") {
    throw new Error(`Continuous DOM window did not render page ${targetPage}.`);
  }

  if (finalShellCount > maxDomPages || continuousDomWindowStart <= 1) {
    throw new Error(`Continuous DOM window did not move correctly; shells=${finalShellCount}.`);
  }

  updateSelfTestResult(
    "passed",
    `continuous DOM window stayed at ${finalShellCount}/${pdfDoc.numPages} pages`,
  );
  showStatus("自测通过：长 PDF 仅保留窗口内页面节点。");
}

function assertSelfTestFullscreenPaint(label) {
  const viewport = els.canvasWrap.getBoundingClientRect();
  const visible = getActuallyVisibleContinuousShells();
  const hasVisibleInk = visible.some((shell) => {
    const canvas = shell.querySelector("canvas");
    if (shell.dataset.rendered !== "true" || !canvas || canvas.width < 2 || canvas.height < 2) return false;
    const rect = canvas.getBoundingClientRect();
    return rect.bottom > viewport.top && rect.top < viewport.bottom && !isCanvasLikelyBlank(canvas);
  });
  if (!hasVisibleInk) {
    throw new Error(`${label}: no painted PDF content intersects the viewport without scrolling.`);
  }
  if (Math.abs(getAvailableCanvasWidth() - lastLayoutWidth) > 1) {
    throw new Error(`${label}: PDF was rendered for an outdated fullscreen width.`);
  }
}

async function runFullscreenProgressSelfTest() {
  const documentId = `${DOCUMENT_ID_PREFIX}selftest-fullscreen-progress`;
  const targetPage = 110;

  updateSelfTestResult("running", "prepare fullscreen progress PDF");
  showStatus("自测：准备全屏进度测试...", true);
  await deleteStoredDocument(documentId).catch(() => {});
  deleteDocumentProgress(documentId);

  const record = createSelfTestPdfRecord(documentId, "fullscreen progress", 120);
  await putStoredDocument(record);
  state.mode = READ_MODES.PAGED;
  await openSelfTestRecord(record, { resetProgress: true }, "fullscreen progress PDF");

  state.mode = READ_MODES.SCROLL;
  state.page = 1;
  state.scrollPage = 1;
  await renderContinuousDocument(1, { behavior: "auto", restoreScroll: false });
  ensureContinuousDomWindow(targetPage);
  const precedingPage = targetPage - 1;
  const precedingPageHeight = getContinuousPageHeight(precedingPage);
  setContinuousScrollTop(
    getContinuousPageTopOffset(precedingPage) +
      precedingPageHeight -
      els.canvasWrap.clientHeight * 0.2,
  );
  await renderContinuousPage(targetPage, renderToken, {
    force: true,
    throwOnError: true,
  });
  await waitForNextFrame();
  continuousProgrammaticScrollTarget = 0;
  continuousProgrammaticScrollUntil = 0;
  updateCurrentPageFromScroll();

  const before = captureContinuousReadingAnchor();

  if (!before || before.page !== targetPage || state.page !== targetPage) {
    throw new Error(`Fullscreen progress self-test did not reach page ${targetPage}.`);
  }

  if (state.scrollPage === state.page) {
    throw new Error("Fullscreen progress self-test did not create a cross-page viewport.");
  }

  try {
    await toggleAppFullscreen();
    assertSelfTestFullscreenPaint("Enter fullscreen");
    const entered = captureContinuousReadingAnchor();

    if (!entered || entered.page !== before.page || state.page !== before.page) {
      throw new Error(`Entering fullscreen changed progress from page ${before.page} to ${state.page}.`);
    }

    await toggleAppFullscreen();
    assertSelfTestFullscreenPaint("Exit fullscreen");
    const exited = captureContinuousReadingAnchor();

    if (!exited || exited.page !== before.page || state.page !== before.page) {
      throw new Error(`Exiting fullscreen changed progress from page ${before.page} to ${state.page}.`);
    }
  } finally {
    if (appFullscreen) {
      await toggleAppFullscreen();
    }
  }

  updateSelfTestResult("passed", `fullscreen painted visible content and preserved PDF progress at page ${targetPage}`);
  showStatus(`自测通过：全屏进出无需滚动即可显示，保持在第 ${targetPage} 页。`);
}

async function runFullscreenScrollSelfTest() {
  const record = createSelfTestPdfRecord(`${DOCUMENT_ID_PREFIX}selftest-fullscreen-scroll`, "mixed pages", 120, 0, [], [240, 1080, 540, 1600, 720]);
  await putStoredDocument(record);
  state.mode = READ_MODES.SCROLL;
  await openSelfTestRecord(record, { resetProgress: true }, "mixed-size PDF");
  const doc = pdfDoc;
  const originalGetPage = doc.getPage.bind(doc);
  doc.getPage = async (number) => {
    await wait((number % 3) * 45);
    return originalGetPage(number);
  };
  const assertPosition = (label, before) => {
    assertSelfTestFullscreenPaint(label);
    const after = captureContinuousReadingAnchor();
    if (before.page !== after?.page || Math.abs(before.offsetRatio - after.offsetRatio) > 0.025 || state.page !== after.page) {
      throw new Error(`${label}: reading position changed from ${before.page}/${before.offsetRatio.toFixed(3)} to ${after?.page}/${after?.offsetRatio.toFixed(3)} (displayed ${state.page}).`);
    }
  };
  try {
    for (let iteration = 0; iteration < 10; iteration += 1) {
      const page = [8, 23, 47, 64, 89, 103, 76, 51, 28, 9][iteration];
      await goToPage(page);
      await renderContinuousPage(page, renderToken, { force: true, throwOnError: true });
      continuousProgrammaticScrollTarget = 0;
      continuousProgrammaticScrollUntil = 0;
      for (const delta of [95, -40, 130]) {
        cancelContinuousScrollCorrection();
        applyContinuousScrollTopInstant(els.canvasWrap.scrollTop + delta);
        scheduleContinuousScrollUpdate();
        await waitForNextFrame();
      }
      const before = captureContinuousReadingAnchor();
      updateSelfTestResult("running", `scroll/fullscreen cycle ${iteration + 1}/10`);
      showStatus(`自测：滚动后切换全屏 ${iteration + 1}/10…`, true);
      await toggleAppFullscreen();
      assertPosition(`Enter cycle ${iteration + 1}`, before);
      await wait(400);
      assertPosition(`Late enter cycle ${iteration + 1}`, before);
      await toggleAppFullscreen();
      assertPosition(`Exit cycle ${iteration + 1}`, before);
      await wait(400);
      assertPosition(`Late exit cycle ${iteration + 1}`, before);
    }
    updateSelfTestResult("passed", "20 fullscreen transitions after scrolling mixed-size pages kept visible content and reading position");
    showStatus("自测通过：滚动后全屏进出 20 次，画面和阅读位置保持正常。", true);
  } finally {
    doc.getPage = originalGetPage;
    if (appFullscreen) await toggleAppFullscreen();
  }
}

async function runLockSecuritySelfTest() {
  const password = "portable-reader-lock-selftest";
  const originalConfig = window.localStorage.getItem(LOCK_KEY);

  try {
    updateSelfTestResult("running", "create Argon2id lock config");
    const currentConfig = await createCurrentLockConfig(password);

    if (!isCurrentLockConfig(currentConfig) || currentConfig.hash || currentConfig.salt) {
      throw new Error("Current lock configuration is not an Argon2id encoded hash.");
    }

    setLockConfig(currentConfig);

    if (!(await verifyLockPassword(password, { upgradeLegacy: false }))) {
      throw new Error("Argon2id lock configuration rejected the correct password.");
    }

    if (await verifyLockPassword(`${password}-wrong`, { upgradeLegacy: false })) {
      throw new Error("Argon2id lock configuration accepted an incorrect password.");
    }

    updateSelfTestResult("running", "migrate legacy lock config");
    const legacySalt = createSalt();
    const legacyHash = await hashPassword(password, legacySalt);
    setLockConfig({
      hash: legacyHash,
      hashAlgorithm: "SHA-256",
      salt: legacySalt,
      version: 2,
    });

    if (!(await verifyLockPassword(password))) {
      throw new Error("Legacy lock configuration rejected the correct password.");
    }

    const migratedConfig = getLockConfig();

    if (!isCurrentLockConfig(migratedConfig) || migratedConfig.hash || migratedConfig.salt) {
      throw new Error("Legacy lock configuration was not migrated to Argon2id.");
    }

    if (!(await verifyLockPassword(password, { upgradeLegacy: false }))) {
      throw new Error("Migrated Argon2id lock configuration rejected the correct password.");
    }

    updateSelfTestResult("passed", "Argon2id lock verification and legacy migration passed");
    showStatus("自测通过：密码锁已使用 Argon2id，旧配置可自动迁移。");
  } finally {
    if (originalConfig === null) {
      window.localStorage.removeItem(LOCK_KEY);
    } else {
      window.localStorage.setItem(LOCK_KEY, originalConfig);
    }
  }
}

async function runDiagnosticsSelfTest() {
  updateSelfTestResult("running", "prepare diagnostics");
  latestDiagnosticsText = "";
  diagnosticsBuildPromise = null;
  showDiagnosticFailureStatus("这个 PDF 暂时打不开。", {
    documentId: `${DOCUMENT_ID_PREFIX}selftest-diagnostics`,
    error: summarizeError(new Error("diagnostics self-test")),
    phase: "diagnostics-selftest",
  });

  const text = await diagnosticsBuildPromise;

  if (els.statusDiagnosticsButton.hidden) {
    throw new Error("Diagnostics button is hidden after failure status.");
  }

  if (!text || !text.includes("portable-pdf-reader-diagnostics")) {
    throw new Error("Diagnostics text was not prepared.");
  }

  updateSelfTestResult("passed", `diagnostics ready: ${text.length} bytes`);
}

async function runReaderRegressionSelfTest() {
  updateSelfTestResult("running", "blank PDF and temporary document regression");
  window.__portableReaderSelfTestMetrics = {};
  const record = createSelfTestPdfRecord(`${DOCUMENT_ID_PREFIX}selftest-reader-regressions`, "blank pages.pdf", 3, 0, [1, 2, 3]);
  await putStoredDocument(record);
  state.mode = READ_MODES.PAGED;
  await openSelfTestRecord(record, { resetProgress: true }, "blank first page");
  await goToPage(3);
  await setReadMode(READ_MODES.SCROLL);
  await wait(800);
  const renderCount = window.__portableReaderSelfTestMetrics.continuousPageRenders || 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    checkVisibleContinuousPages();
    await wait(600);
  }
  if ((window.__portableReaderSelfTestMetrics.continuousPageRenders || 0) !== renderCount) {
    throw new Error("Legitimate blank pages were rendered again while idle.");
  }

  await setReadMode(READ_MODES.PAGED);
  await goToPage(3);
  persistReaderPositionNow();
  const originalSave = saveDocumentFile;
  try {
    saveDocumentFile = async () => { throw new DOMException("Self-test quota failure", "QuotaExceededError"); };
    const temporaryFile = new File([record.blob], "temporary.pdf", { type: "application/pdf" });
    if (!await handleFileSelection(temporaryFile) || state.documentId !== "") {
      throw new Error("Unsaved PDF did not open as a temporary document.");
    }
    await goToPage(2);
    persistReaderPositionNow();
    if (readDocumentProgress(record.id)?.page !== 3 ||
        JSON.parse(window.localStorage.getItem(STATE_KEY)).documentId !== record.id) {
      throw new Error("Temporary document overwrote saved reading progress.");
    }
  } finally {
    saveDocumentFile = originalSave;
  }
  await openSelfTestRecord(record, {}, "return to saved book");
  if (state.page !== 3) throw new Error("Saved book lost its page after temporary reading.");

  updateSelfTestResult("running", "large export file storage");
  showStatus("自测：验证大文件分块导出...", true);
  const chunkSize = 1024 * 1024;
  async function* chunks() {
    for (let index = 0; index < 33; index += 1) {
      yield new Uint8Array(chunkSize).fill(index + 17);
    }
  }
  const blob = await createExportBlob(chunks(), { size: 33 * chunkSize, type: "application/pdf" });
  try {
    const first = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const last = new Uint8Array(await blob.slice(-16).arrayBuffer());
    if (first.some((byte) => byte !== 17) || last.some((byte) => byte !== 49)) {
      throw new Error("Large export bytes did not match their source.");
    }
  } finally {
    await releaseExportBlob(blob);
  }
  updateSelfTestResult("passed", "blank pages, temporary progress and large export verified");
  showStatus("自测通过：空白页、临时阅读进度和大文件导出正常。", true);
}

async function waitForPdfNavigationSelfTest(predicate, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (predicate()) return;
    await wait(100);
  }
  throw new Error(`PDF navigator: timed out waiting for ${label}`);
}

async function runPdfNavigationSelfTest() {
  const record = createSelfTestPdfRecord(`${DOCUMENT_ID_PREFIX}selftest-navigation`, "Preview 1200", 1200, 0, [], [540, 1080, 720, 1600]);
  await putStoredDocument(record);
  state.mode = READ_MODES.SCROLL;
  await openSelfTestRecord(record, { resetProgress: true }, "thumbnail navigation PDF");
  await navigatePdfFromPreview(148);
  restoreContinuousReadingAnchor({ page: 148, offsetRatio: 0.43, viewportRatio: CONTINUOUS_READING_MARKER_RATIO });
  await wait(400);
  updateCurrentPageFromScroll();
  const origin = capturePdfNavigationPosition();
  saveReaderState();
  const savedPage = JSON.parse(window.localStorage.getItem(STATE_KEY)).page;
  const openPreview = () => {
    if (!pdfNavigator.open()) throw new Error("Preview did not open");
    const panel = document.querySelector(".pdf-navigator-panel").getBoundingClientRect();
    if (Math.abs(panel.top) > 1 || Math.abs(panel.bottom - window.innerHeight) > 2 ||
        Math.abs(panel.left) > 1 || Math.abs(panel.right - window.innerWidth) > 2) throw new Error("Preview must fill the entire reader viewport");
  };
  const select = (page) => {
    const input = document.querySelector("#pdfNavigatorPageInput");
    input.value = String(page);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const commit = async (page) => {
    select(page);
    document.querySelector(".pdf-navigator-go").click();
    await waitForPdfNavigationSelfTest(() => !pdfNavigator.isOpen() && state.page === page, `jump to ${page}`);
  };
  updateSelfTestResult("running", "preview leaves reading position and saved progress unchanged");
  openPreview();
  const strip = document.querySelector(".pdf-navigator-strip");
  for (const [type, y] of [["pointerdown", 300], ["pointermove", 180], ["pointerup", 180]]) {
    strip.dispatchEvent(new PointerEvent(type, { pointerId: 17, pointerType: "touch", clientY: y, bubbles: true, cancelable: true }));
  }
  if (Number(document.querySelector("#pdfNavigatorPageInput").value) <= origin.page || state.page !== origin.page) throw new Error("Vertical thumbnail drag must change only its preview candidate");
  for (const page of [400, 900, 1, 1200, 900]) select(page);
  await waitForPdfNavigationSelfTest(() => document.querySelectorAll(".pdf-navigator-thumbnail canvas").length === 3, "three real thumbnails");
  const previewAnchor = captureContinuousReadingAnchor();
  if (state.page !== origin.page || previewAnchor.page !== origin.page ||
      Math.abs(previewAnchor.offsetRatio - origin.continuousAnchor.offsetRatio) > 0.02 ||
      JSON.parse(window.localStorage.getItem(STATE_KEY)).page !== savedPage) throw new Error("Preview changed reading progress");
  await commit(900);
  const back = document.querySelector("#pdfNavigatorReturnButton");
  if (back.hidden || !back.textContent.includes(String(origin.page))) throw new Error("Missing original return point");
  await goToPage(901);
  await renderContinuousPage(901, renderToken, { force: true });
  if (!back.textContent.includes(String(origin.page))) throw new Error("Ordinary page turn replaced the original return point");
  updateSelfTestResult("running", "fullscreen retains navigation history and preview does not move the PDF");
  await toggleAppFullscreen();
  if (back.hidden) throw new Error("Fullscreen cleared the return point");
  openPreview();
  select(1200);
  document.querySelector(".pdf-navigator-close").click();
  await toggleAppFullscreen();
  back.click();
  await waitForPdfNavigationSelfTest(() => back.hidden && !pdfNavigationTransaction, "precise continuous return");
  await wait(350);
  const returned = captureContinuousReadingAnchor();
  if (returned.page !== origin.page || Math.abs(returned.offsetRatio - origin.continuousAnchor.offsetRatio) > 0.025) throw new Error("Returning lost the page's reading position");
  assertSelfTestFullscreenPaint("Thumbnail return");

  updateSelfTestResult("running", "paged preview restores zoom and reading point");
  await setReadMode(READ_MODES.PAGED);
  state.zoom = 1.6;
  await renderPage(148);
  els.canvasWrap.scrollLeft = Math.max(0, els.canvasWrap.scrollWidth - els.canvasWrap.clientWidth) / 2;
  els.canvasWrap.scrollTop = Math.min(180, Math.max(0, els.canvasWrap.scrollHeight - els.canvasWrap.clientHeight));
  const paged = capturePdfNavigationPosition();
  openPreview();
  await commit(777);
  back.click();
  await waitForPdfNavigationSelfTest(() => back.hidden && !pdfNavigationTransaction, "precise paged return");
  const pagedAfter = capturePagedReadingAnchor();
  if (state.zoom !== paged.zoom || pagedAfter.page !== paged.page ||
      Math.abs(pagedAfter.xRatio - paged.pagedAnchor.xRatio) > 0.025 ||
      Math.abs(pagedAfter.yRatio - paged.pagedAnchor.yRatio) > 0.025) throw new Error("Paged return lost zoom or its anchor");

  updateSelfTestResult("running", "switching books clears previews; a one-page PDF remains usable");
  openPreview();
  select(1000);
  const short = createSelfTestPdfRecord(`${DOCUMENT_ID_PREFIX}selftest-navigation-short`, "Single page", 1);
  await putStoredDocument(short);
  await openSelfTestRecord(short, { resetProgress: true }, "single-page navigation PDF");
  if (pdfNavigator.isOpen() || !back.hidden) throw new Error("Old preview survived a document switch");
  openPreview();
  await waitForPdfNavigationSelfTest(() => document.querySelectorAll(".pdf-navigator-thumbnail canvas").length === 1, "single-page thumbnail");
  if (!document.querySelector("#pdfNavigatorRange").disabled) throw new Error("Single-page slider should be disabled");
  pdfNavigator.close();
  state.mode = READ_MODES.SCROLL;
  state.zoom = 1;
  await openSelfTestRecord(record, { resetProgress: true }, "final navigation PDF");
  await navigatePdfFromPreview(148);
  updateSelfTestResult("passed", "real thumbnails, preview isolation, fullscreen, precise return in both modes and document switching passed");
  showStatus("自测通过：缩略图、预览进度隔离、全屏、精确返回和切书正常。", true);
}

async function runLibraryConcurrencySelfTest() {
  const password = "concurrent-import-selftest";
  const bytes = createSelfTestPdfBytes("concurrent", 3, PDF_RANGE_CHUNK_SIZE * 2);
  const file = new File([bytes], "selftest-concurrent.pdf", { type: "application/pdf", lastModified: 1 });
  const id = createDocumentId(file.name, file.size, file.lastModified);
  await deleteStoredDocument(id);
  setLockConfig(await createCurrentLockConfig(password));
  setSessionPassword(password);
  try {
    const [first, second] = await Promise.all([saveDocumentFile(file), saveDocumentFile(file)]);
    const generation = first.encryptedChunkStorage;
    if (generation.storageId !== second.encryptedChunkStorage?.storageId ||
        await countStoredDocumentChunks(first) !== generation.chunkCount) {
      throw new Error("Concurrent imports did not keep a complete shared generation.");
    }
    const progress = getProgressMap();
    progress[id] = { page: 3 };
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    // Model an incomplete record left by an older release, then reselect the original.
    await withChunkStore("readwrite", (chunks) => chunks.delete([generation.storageId, 0]));
    const repaired = await saveDocumentFile(file);
    const source = await createDocumentSourceFromRecord(repaired);
    const restored = await source.readRange(0, source.length);
    if (repaired.encryptedChunkStorage.storageId === generation.storageId ||
        restored.length !== bytes.length || !restored.every((byte, i) => byte === bytes[i]) ||
        readDocumentProgress(id)?.page !== 3) throw new Error("Re-import failed to repair the original bytes and progress.");
    updateSelfTestResult("passed", "concurrent imports and repair preserved every byte and the saved page");
    showStatus("自测通过，并发导入与原文件修复均保留了正文和进度。");
  } finally {
    await deleteStoredDocument(id);
    deleteDocumentProgress(id);
    window.localStorage.removeItem(LOCK_KEY);
    clearSessionPassword();
  }
}

async function createEpubReadingFixture(name, missingChapter = false) {
  const zip = new window.JSZip();
  const xhtml = (body) => `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Reading test</title></head><body>${body}</body></html>`;
  zip.file("mimetype", "application/epub+zip");
  zip.file("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file("book.opf", `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${name}</dc:identifier><dc:title>${name}</dc:title><dc:language>en</dc:language></metadata>
    <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="plate.svg" media-type="image/svg+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`);
  zip.file("nav.xhtml", xhtml('<nav epub:type="toc"><ol><li><a href="a.xhtml#middle">Middle</a></li></ol></nav>'));
  zip.file("plate.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="100"><rect width="180" height="100" fill="green"/></svg>');
  const image = '<img src="plate.svg" width="180" height="100" alt="test plate"/>';
  const paragraphs = Array.from({ length: 60 }, (_, i) =>
    (i === 30 ? '<h2 id="middle">Middle</h2>' : '') +
    `<p data-paragraph="${i}">${("Paragraph " + i + " in the book. ").repeat(24)}</p>`).join("");
  if (!missingChapter) zip.file("a.xhtml", xhtml(`<h1>${name}</h1><div>${image.repeat(3)}</div>${("<figure>" + image + "</figure>").repeat(8)}${paragraphs}`));
  zip.file("b.xhtml", xhtml("<h1>Second chapter</h1>"));
  return new File([await zip.generateAsync({ type: "blob" })], name + ".epub", { type: "application/epub+zip" });
}

async function runEpubReadingSelfTest() {
  const first = await createEpubReadingFixture("Illustrations");
  const second = await createEpubReadingFixture("Another book");
  if (!await openTemporaryDocument(first)) throw new Error("Cannot open EPUB fixture.");
  const view = getPrimaryEpubView();
  const doc = view.contents.document;
  const pictures = Array.from(doc.querySelectorAll("div > img"));
  if (pictures.length !== 3 || pictures.some((img) => !img.naturalWidth || !img.getBoundingClientRect().width)) {
    throw new Error("An illustration disappeared from the shared container.");
  }
  await jumpToEpubTocEntry(getEpubTocEntries()[0]);
  const container = getEpubScrollContainer();
  if (Math.abs(doc.getElementById("middle").getBoundingClientRect().top - container.scrollTop) > 8) {
    throw new Error("The table of contents lost its fragment.");
  }
  container.scrollTop = doc.querySelector('[data-paragraph="36"]').getBoundingClientRect().top;
  await waitForNextFrame();
  await setEpubReadMode(READ_MODES.PAGED);
  const paged = getPrimaryEpubView();
  const frame = paged.iframe.getBoundingClientRect();
  const bounds = els.epubViewer.getBoundingClientRect();
  const paragraph = paged.contents.document.querySelector('[data-paragraph="36"]');
  if (!Array.from(paragraph.getClientRects()).some((r) => frame.left + r.right > bounds.left &&
      frame.left + r.left < bounds.right && frame.top + r.bottom > bounds.top && frame.top + r.top < bounds.bottom)) {
    throw new Error("Changing flow skipped the original reading paragraph.");
  }
  await setEpubReadMode(READ_MODES.SCROLL);
  const oldNavigation = navigateEpub("next");
  await openTemporaryDocument(second);
  await oldNavigation;
  if (getPrimaryEpubView()?.contents.document.querySelector("h1")?.textContent !== "Another book" ||
      getStatusText().includes("失败")) throw new Error("An old chapter navigation changed the new book.");
  if (await openTemporaryDocument(await createEpubReadingFixture("Incomplete", true)) ||
      epubNavigationInProgress || !getStatusText().includes("打不开")) throw new Error("A missing spine item left the reader busy.");
  updateSelfTestResult("passed", "image groups, CFI, TOC fragments, stale navigation and failed EPUB opens verified");
  showStatus("自测通过，EPUB 插图、阅读定位、切书和打开失败均已验证。");
}

function marginFixture() {
  const text = "BT /F1 22 Tf 170 635 Td (Margin marker) Tj ET";
  const drawing = "0.1 g 150 180 286 10 re f 157 765 190 8 re f " + text;
  const image = "q 240 0 0 340 180 320 cm BI /W 2 /H 2 /CS /G /BPC 8 /F /AHx ID 20409070> EI Q";
  const pages = [
    { box: "0 0 610 990", stream: drawing }, { box: "0 0 610 990", stream: "" },
    { box: "15 25 625 1015", rotate: 90, stream: drawing }, { box: "0 0 640 960", stream: image },
    { box: "0 0 600 800", stream: "0.8 g 0 0 600 800 re f" },
  ];
  const bytes = createSelfTestPdfBytes("Margins", pages.length, 0, [], [], pages);
  return new File([bytes], "白边测试.pdf", { type: "application/pdf", lastModified: 1234 });
}

async function checkCropText(pageNumber) {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = getScaledViewport(page);
  const canvas = els.canvas;
  const visible = () => Array.from(canvas.parentElement.querySelectorAll(".pdf-text-layer span"))
    .find(span => span.textContent.includes("Margin marker") && span.isConnected);
  await waitForPdfNavigationSelfTest(() => Boolean(visible()), "cropped PDF text layer");
  const rect = visible().getBoundingClientRect();
  const image = canvas.getBoundingClientRect();
  const [x, y] = viewport.convertToViewportPoint(170, 635);
  const left = image.left + x, top = image.top + y;
  if (left < rect.left - 4 || left > rect.right + 4 || top < rect.top - 4 || top > rect.bottom + 4) {
    throw new Error("Cropped text selection does not align with the original text baseline on page " + pageNumber);
  }
}

async function runPdfCropSelfTest() {
  const file = marginFixture();
  if (!await handleFileSelection(file)) throw new Error("Cannot open margin fixture");
  const id = state.documentId;
  await setReadMode(READ_MODES.PAGED);
  const first = await pdfDoc.getPage(1);
  const original = getScaledViewport(first);
  await changePdfCrop(true);
  if (!state.pdfCrop || getScaledViewport(first).scale <= original.scale * 1.25) throw new Error("White margins did not enlarge the PDF content");
  await checkCropText(1);
  pdfTools.open("search");
  const input = document.querySelector("#pdfSearchInput");
  input.value = "Margin marker";
  input.form.requestSubmit();
  const result = () => document.querySelector(".pdf-search-results button");
  await waitForPdfNavigationSelfTest(() => Boolean(result()), "cropped PDF search result");
  result().click();
  const highlight = () => els.canvas.parentElement.querySelector(".pdf-text-match.is-selected");
  await waitForPdfNavigationSelfTest(() => Boolean(highlight()), "selected search result on cropped page");
  const mark = highlight().getBoundingClientRect();
  const sheet = els.canvas.getBoundingClientRect();
  const sx = els.canvas.width / sheet.width, sy = els.canvas.height / sheet.height;
  const markedPixels = els.canvas.getContext("2d").getImageData(
    Math.floor((mark.left - sheet.left) * sx), Math.floor((mark.top - sheet.top) * sy),
    Math.max(1, Math.ceil(mark.width * sx)), Math.max(1, Math.ceil(mark.height * sy)),
  ).data;
  let dark = 0;
  for (let i = 0; i < markedPixels.length; i += 4) {
    if (markedPixels[i] < 100 && markedPixels[i + 3] === 255) dark++;
  }
  if (dark < 12 || highlight().textContent !== "Margin marker") throw new Error("Cropped search highlight missed the printed text");
  await goToPage(2);
  if (pdfMargins.get(await pdfDoc.getPage(2)).left !== 0) throw new Error("Blank page was cropped");
  await goToPage(3);
  await checkCropText(3);
  await goToPage(4);
  if (pdfMargins.get(await pdfDoc.getPage(4)).left < 0.1) throw new Error("Image-only page was not independently cropped");
  await goToPage(5);
  const fullBleed = pdfMargins.get(await pdfDoc.getPage(5));
  if (fullBleed.left || fullBleed.top || fullBleed.right !== 1 || fullBleed.bottom !== 1) throw new Error("Full-bleed illustration was clipped");
  await goToPage(1);
  await setReadMode(READ_MODES.SCROLL);
  await scrollToContinuousPage(1);
  const before = captureContinuousReadingAnchor();
  await changePdfCrop(false);
  if (captureContinuousReadingAnchor()?.page !== before?.page) throw new Error("Crop toggle moved to another continuous page");
  await changePdfCrop(true);
  if (!readDocumentProgress(id)?.pdfCrop || !els.continuousPages.querySelector('[data-rendered="true"] canvas')) throw new Error("Continuous crop did not commit");
  await openTemporaryDocument(file);
  if (state.pdfCrop) throw new Error("Temporary file inherited a different book's margins");
  if (!await openDocumentFromLibrary(id) || !state.pdfCrop) throw new Error("Crop setting did not reopen with its book");
  updateSelfTestResult("passed", "cropped selectable text and search highlights, rotation, scan, blank, full-bleed, continuous mode and per-book restore verified");
}

async function runAppearanceShelfSelfTest() {
  const book = await createEpubReadingFixture("山行手记");
  if (!await handleFileSelection(book)) throw new Error("Cannot open appearance fixture");
  const id = state.documentId;
  setEpubLoading(true);
  const appearanceButtons = [...els.epubAppearance.querySelectorAll("button")];
  if (!els.moreButton.disabled || appearanceButtons.some(button => !button.disabled)) {
    throw new Error("EPUB appearance accepted input while a new chapter was loading");
  }
  setEpubLoading(false);
  await waitForPdfNavigationSelfTest(() => !els.moreButton.disabled && !els.epubLarger.disabled, "ready EPUB appearance controls");
  function paragraphVisible() {
    const view = getPrimaryEpubView();
    const paragraph = view.contents.document.querySelector('[data-paragraph="32"]');
    const frame = view.iframe.getBoundingClientRect(), bounds = els.epubViewer.getBoundingClientRect();
    return Array.from(paragraph.getClientRects()).some(r => frame.left + r.right > bounds.left &&
      frame.left + r.left < bounds.right && frame.top + r.bottom > bounds.top && frame.top + r.top < bounds.bottom);
  }
  const view = getPrimaryEpubView();
  const paragraph = view.contents.document.querySelector('[data-paragraph="32"]');
  getEpubScrollContainer().scrollTop = paragraph.getBoundingClientRect().top;
  await waitForNextFrame();
  await changeEpubAppearance({ size: 20, spacing: "loose", paper: "night" });
  const computed = view.iframe.contentWindow.getComputedStyle(paragraph);
  if (!paragraphVisible() || computed.fontSize !== "20px" || computed.lineHeight !== "41px" ||
      view.contents.document.documentElement.dataset.readerPaper !== "night") throw new Error("Scroll typography or original reading paragraph was lost");
  await setEpubReadMode(READ_MODES.PAGED);
  await Promise.all([changeEpubAppearance({ size: 22 }), changeEpubAppearance({ size: 24 })]);
  if (!paragraphVisible() || state.epubAppearance.size !== 24) throw new Error("Rapid reflow lost the paged reading anchor");
  const other = await createEpubReadingFixture("巷口来信");
  await handleFileSelection(other);
  if (state.epubAppearance.size !== 18 || state.epubAppearance.paper !== "system") throw new Error("Another book inherited the appearance");
  await openLibrary();
  const hero = els.libraryList.querySelector('[data-featured="true"] .library-name');
  if (hero?.textContent !== "巷口来信") throw new Error("Recent book not featured");
  els.librarySearch.value = "山行";
  applyShelfSearch();
  const visibleRows = Array.from(els.libraryList.querySelectorAll(".library-item")).filter(row => !row.hidden);
  if (visibleRows.length !== 1 || visibleRows[0].dataset.documentId !== id) throw new Error("Shelf title search selected the wrong record");
  const menu = visibleRows[0].querySelector("details");
  if (menu.open || !menu.querySelector(".library-export") || !menu.querySelector(".library-delete")) throw new Error("Shelf management menu missing");
  await openDocumentFromLibrary(id);
  if (state.epubAppearance.size !== 24 || state.epubAppearance.paper !== "night" || !paragraphVisible()) throw new Error("Saved per-book appearance or position was lost");
  updateSelfTestResult("passed", "live typography and reading anchors in both modes, per-book settings, recent shelf, title search and actions verified");
}

async function runSelfTest(mode) {
  if (
    ![
      "continuous-window",
      "diagnostics",
      "encrypted-switch",
      "fullscreen-progress",
      "fullscreen-scroll",
      "lock-security",
      "library-concurrency",
      "epub-reading",
      "appearance-shelf",
      "pdf-crop",
      "rapid-switch",
      "reader-regressions",
      "pdf-navigation",
    ].includes(mode)
  ) {
    showStatus(`未知自测：${mode}`, true);
    return;
  }

  try {
    if (mode === "pdf-crop") {
      await runPdfCropSelfTest();
    } else if (mode === "appearance-shelf") {
      await runAppearanceShelfSelfTest();
    } else if (mode === "epub-reading") {
      await runEpubReadingSelfTest();
    } else if (mode === "library-concurrency") {
      await runLibraryConcurrencySelfTest();
    } else if (mode === "pdf-navigation") {
      await runPdfNavigationSelfTest();
    } else if (mode === "reader-regressions") {
      await runReaderRegressionSelfTest();
    } else if (mode === "diagnostics") {
      await runDiagnosticsSelfTest();
    } else if (mode === "continuous-window") {
      await runContinuousWindowSelfTest();
    } else if (mode === "fullscreen-progress") {
      await runFullscreenProgressSelfTest();
    } else if (mode === "fullscreen-scroll") {
      await runFullscreenScrollSelfTest();
    } else if (mode === "lock-security") {
      await runLockSecuritySelfTest();
    } else if (mode === "rapid-switch") {
      await runRapidSwitchSelfTest();
    } else {
      await runEncryptedSwitchSelfTest();
    }
  } catch (error) {
    console.error(error);
    updateSelfTestResult("failed", error?.message || String(error));
    showStatus(`自测失败：${error?.message || error}`, true);
  }
}

export function startBrowserSelfTests() {
  const mode = new URLSearchParams(location.search).get("selftest");
  if (!mode || !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) || getLockConfig()) {
    startReader();
    return;
  }
  setPdfSourceMetricHandler((name) => {
    const metrics = window.__portableReaderSelfTestMetrics ||= {};
    metrics[name] = (metrics[name] || 0) + 1;
  });
  runSelfTest(mode).catch((error) => {
    console.error(error);
    updateSelfTestResult("failed", String(error));
  });
}
