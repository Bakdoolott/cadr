import { decodeImage, layoutTextSheets, loadPhoto, PHOTO_TEXT_FONT, renderPhoto, renderTextSheet } from "./photo.js";

const photoFile = document.getElementById("photo-file");
const dropZone = document.getElementById("drop-zone");
const uploadTitle = document.getElementById("upload-title");
const removePhotoButton = document.getElementById("photo-remove");
const photoStatus = document.getElementById("photo-status");
const fileHint = photoStatus.textContent;
const photoText = document.getElementById("photo-text");
const photoFontStatus = document.getElementById("photo-font-status");
const photoFormat = document.getElementById("photo-format");
const photoDimensions = document.getElementById("photo-dimensions");
const canvas = document.getElementById("photo-canvas");
const downloadButton = document.getElementById("photo-download");
const downloadStatus = document.getElementById("download-status");

let activePhoto;
let photoLogo;
let pageBackground;
let photoRequest = 0;
let loading = false;
let loadingPhotoFont = true;
let loadingLogo = true;
let exporting = false;
let renderFrame = 0;

function showStatus(element, message, error = false) {
  element.textContent = message;
  element.classList.toggle("error", error);
}

function updateDownloadButton() {
  const hasText = Boolean(photoText.value.trim());
  downloadButton.disabled = loading || loadingLogo || exporting || (hasText && loadingPhotoFont) || (!activePhoto && !hasText);
}

function updateBackgroundControls() {
  const hasPhoto = Boolean(activePhoto);
  uploadTitle.textContent = hasPhoto ? "Заменить фото" : "Выбрать фото";
  removePhotoButton.hidden = !hasPhoto;
  canvas.setAttribute("aria-label", hasPhoto ? "Фотография с надписью" : "Фон для надписи");
  showStatus(downloadStatus, hasPhoto ? "" : pageBackground ? "Свой фон" : "Белый фон");
}

function drawPreview() {
  renderPhoto(canvas, activePhoto?.image, {
    text: photoText.value,
    opaque: photoFormat.value === "image/jpeg",
    logo: photoLogo,
    background: pageBackground,
  });
}

function schedulePreview() {
  updateDownloadButton();

  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    drawPreview();
  });
}

async function choosePhoto(file) {
  const request = ++photoRequest;
  loading = true;
  updateDownloadButton();
  showStatus(photoStatus, "Открываем фото…");

  try {
    const image = await loadPhoto(file);
    if (request !== photoRequest) return;

    activePhoto = { image, name: file.name };
    drawPreview();
    updateBackgroundControls();
    showStatus(photoStatus, file.name);
  } catch (error) {
    if (request === photoRequest) showStatus(photoStatus, error.message, true);
  } finally {
    if (request === photoRequest) {
      loading = false;
      updateDownloadButton();
    }
  }
}

photoFile.addEventListener("change", () => {
  const [file] = photoFile.files;
  photoFile.value = "";
  if (file) void choosePhoto(file);
});

removePhotoButton.addEventListener("click", () => {
  photoRequest += 1;
  loading = false;
  activePhoto = undefined;
  updateBackgroundControls();
  showStatus(photoStatus, fileHint);
  schedulePreview();
  photoFile.focus({ preventScroll: true });
});

dropZone.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  dropZone.classList.add("dragging");
});

dropZone.addEventListener("dragleave", (event) => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("dragging");
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  const [file] = event.dataTransfer.files;
  if (file) void choosePhoto(file);
});

photoText.addEventListener("input", schedulePreview);
photoFormat.addEventListener("change", schedulePreview);

async function downloadCanvas(source, format, baseName) {
  const blob = await new Promise((resolve) => source.toBlob(resolve, format, 0.93));
  if (!blob) throw new Error("Canvas export failed");

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${baseName}.${blob.type === "image/png" ? "png" : "jpg"}`;
  document.body.append(link);
  link.click();
  link.remove();
  // Leave time for the browser to pick up the finished download.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

downloadButton.addEventListener("click", async () => {
  if (downloadButton.disabled) return;
  exporting = true;
  updateDownloadButton();
  const photo = activePhoto;
  const format = photoFormat.value;
  showStatus(downloadStatus, "Готовим файл…");

  try {
    drawPreview();
    const photoName = photo?.name.replace(/\.[^.]+$/u, "").slice(0, 100) || "фото";
    const baseName = photo ? `${photoName}-с-текстом` : "надпись";
    await downloadCanvas(canvas, format, baseName);
    if (activePhoto === photo) showStatus(downloadStatus, photo ? "" : pageBackground ? "Свой фон" : "Белый фон");
  } catch {
    if (activePhoto === photo) showStatus(downloadStatus, "Не удалось сохранить изображение. Попробуйте ещё раз.", true);
  } finally {
    exporting = false;
    updateDownloadButton();
  }
});

const captionInput = document.getElementById("caption-input");
const captionOutput = document.getElementById("caption-output");
const captionCount = document.getElementById("caption-count");
const copyButton = document.getElementById("copy-caption");
const copyStatus = document.getElementById("copy-status");

function updateCaption() {
  const text = captionInput.value
    .split(/\r\n?|\n/u)
    .map((line) => line.trim())
    .join("\n")
    .trim()
    .replace(/\n{3,}/gu, "\n\n");
  captionOutput.value = text;
  captionCount.textContent = `${Array.from(text).length} симв.`;
  copyButton.disabled = !text;
  showStatus(copyStatus, "");
}

captionInput.addEventListener("input", updateCaption);

copyButton.addEventListener("click", async () => {
  const text = captionOutput.value;
  if (!text) return;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      if (text === captionOutput.value) showStatus(copyStatus, "Подпись скопирована.");
      return;
    }
  } catch {
    // Keep copying available when the browser denies Clipboard API access.
  }

  if (text !== captionOutput.value) return;
  captionOutput.focus();
  captionOutput.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    // The text stays selected for the system's copy command.
  }
  if (copied) copyButton.focus({ preventScroll: true });
  showStatus(copyStatus, copied ? "Подпись скопирована." : "Подпись выделена. Скопируйте её вручную.");
});

const sheetText = document.getElementById("sheet-text");
const sheetCanvas = document.getElementById("sheet-canvas");
const sheetNavigation = document.getElementById("sheet-navigation");
const previousSheet = document.getElementById("sheet-previous");
const nextSheet = document.getElementById("sheet-next");
const sheetPageLabel = document.getElementById("sheet-page");
const sheetDownload = document.getElementById("sheet-download");
const sheetStatus = document.getElementById("sheet-status");

let textSheets = [];
let sheetIndex = 0;
let exportingSheet = false;

function updateSheetDownload() {
  sheetDownload.disabled = exportingSheet || textSheets.length === 0;
}

function drawCurrentSheet() {
  renderTextSheet(sheetCanvas, textSheets[sheetIndex] ?? [], pageBackground);
  sheetNavigation.hidden = textSheets.length < 2;
  previousSheet.disabled = sheetIndex === 0;
  nextSheet.disabled = sheetIndex + 1 >= textSheets.length;
  sheetPageLabel.textContent = textSheets.length ? `Лист ${sheetIndex + 1} из ${textSheets.length}` : "";
  showStatus(sheetStatus, "");
  updateSheetDownload();
}

function updateSheets() {
  textSheets = layoutTextSheets(sheetCanvas, sheetText.value);
  sheetIndex = 0;
  drawCurrentSheet();
}

sheetText.addEventListener("input", updateSheets);
previousSheet.addEventListener("click", () => {
  if (previousSheet.disabled) return;
  sheetIndex -= 1;
  drawCurrentSheet();
});
nextSheet.addEventListener("click", () => {
  if (nextSheet.disabled) return;
  sheetIndex += 1;
  drawCurrentSheet();
});

sheetDownload.addEventListener("click", async () => {
  if (sheetDownload.disabled) return;
  const page = textSheets[sheetIndex];
  const baseName = textSheets.length === 1 ? "лист" : `лист-${sheetIndex + 1}`;
  exportingSheet = true;
  updateSheetDownload();
  showStatus(sheetStatus, "Готовим файл…");

  try {
    await downloadCanvas(sheetCanvas, "image/png", baseName);
    if (page === textSheets[sheetIndex]) showStatus(sheetStatus, "");
  } catch {
    if (page === textSheets[sheetIndex]) showStatus(sheetStatus, "Не удалось сохранить лист. Попробуйте ещё раз.", true);
  } finally {
    exportingSheet = false;
    updateSheetDownload();
  }
});

photoDimensions.textContent = `${canvas.width} × ${canvas.height} px`;
updateBackgroundControls();
schedulePreview();
updateCaption();
updateSheets();

decodeImage("./assets/logo.png")
  .then(
    (image) => { photoLogo = image; },
    () => showStatus(downloadStatus, "Не удалось загрузить логотип.", true),
  )
  .finally(() => {
    loadingLogo = false;
    schedulePreview();
  });

const BACKGROUND_FILES = ["./assets/background.jpg", "./assets/background.jpeg", "./assets/background.png", "./assets/background.webp"];

async function loadPageBackground() {
  for (const url of BACKGROUND_FILES) {
    try {
      pageBackground = await decodeImage(url);
      return;
    } catch {
      // Try the next allowed file name.
    }
  }
}

loadPageBackground().then(() => {
  updateBackgroundControls();
  schedulePreview();
  drawCurrentSheet();
});

document.fonts.load(PHOTO_TEXT_FONT, "АA")
  .then(
    () => showStatus(photoFontStatus, ""),
    () => showStatus(photoFontStatus, "Пока Montserrat недоступен, используется запасной шрифт."),
  )
  .finally(() => {
    loadingPhotoFont = false;
    schedulePreview();
  });
