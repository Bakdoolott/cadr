const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_INPUT_EDGE = 10_000;
const MAX_INPUT_PIXELS = 40_000_000;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const PHOTO_TEXT_SIZE = 70;
const MAX_PHOTO_LINES = 4;
const PHOTO_TOP_ANCHOR_LINES = 3;
const PHOTO_LINE_HEIGHT = 80;
const PHOTO_SHADE = 0.48;
const SHEET_FONT = "27px Inter, system-ui, sans-serif";
const SHEET_LINE_HEIGHT = 36;

export const PHOTO_TEXT_FONT = `700 ${PHOTO_TEXT_SIZE}px "Montserrat", Arial, sans-serif`;

function jpegDimensions(view) {
  let offset = 2;
  while (offset < view.byteLength && view.getUint8(offset) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset += 1;
    if (offset === view.byteLength) break;

    const marker = view.getUint8(offset++);
    if (marker === 0x00 || marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > view.byteLength) break;

    const size = view.getUint16(offset);
    if (size < 2 || offset + size > view.byteLength) break;

    // The start-of-frame segment contains the encoded width and height.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (size < 8) break;
      return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3), type: "image/jpeg" };
    }
    offset += size;
  }
  return null;
}

function webpDimensions(view) {
  const fileSize = view.getUint32(4, true) + 8;
  const chunkSize = view.getUint32(16, true);
  if (fileSize > view.byteLength || 20 + chunkSize > fileSize) return null;

  const type = "image/webp";
  switch (view.getUint32(12)) {
    case 0x56503858: { // VP8X
      if (chunkSize !== 10) return null;
      const width = 1 + (view.getUint32(24, true) & 0xffffff);
      const height = 1 + view.getUint16(27, true) + view.getUint8(29) * 0x10000;
      return { width, height, type };
    }
    case 0x5650384c: { // VP8L
      if (chunkSize < 5 || view.getUint8(20) !== 0x2f) return null;
      const dimensions = view.getUint32(21, true);
      return { width: 1 + (dimensions & 0x3fff), height: 1 + ((dimensions >>> 14) & 0x3fff), type };
    }
    case 0x56503820: { // VP8
      if (chunkSize < 10 || (view.getUint32(22) & 0xffffff) !== 0x9d012a) return null;
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, type };
    }
    default:
      return null;
  }
}

function readPhotoHeader(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegDimensions(view);

  if (bytes.length >= 24 && PNG_SIGNATURE.every((byte, index) => byte === bytes[index]) &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    return { width: view.getUint32(16), height: view.getUint32(20), type: "image/png" };
  }

  if (bytes.length >= 20 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    return webpDimensions(view);
  }

  return null;
}

function checkDimensions(width, height) {
  if (width < 1 || height < 1) throw new Error("У фото некорректные размеры.");
  if (Math.max(width, height) > MAX_INPUT_EDGE || width * height > MAX_INPUT_PIXELS) {
    throw new Error("Загрузите фото до 40 Мп и до 10 000 пикселей по каждой стороне.");
  }
}

export async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    throw new Error("Не удалось открыть фото. Попробуйте другой файл.");
  }
}

export async function loadPhoto(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error("Загрузите фото размером до 25 МБ.");

  const header = readPhotoHeader(await file.arrayBuffer());
  if (!header) throw new Error("Выберите фото в формате JPEG, PNG или WebP.");
  checkDimensions(header.width, header.height);

  const url = URL.createObjectURL(file.slice(0, file.size, header.type));
  try {
    const image = await decodeImage(url);
    checkDimensions(image.naturalWidth, image.naturalHeight);
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function* characters(text) {
  if (!graphemes) {
    yield* text;
    return;
  }
  for (const { segment } of graphemes.segment(text)) yield segment;
}

function* wrapLines(context, text, maxWidth, { splitLongWords = true } = {}) {
  for (const paragraph of text.split("\n")) {
    let line = "";
    let previousWordEnd = 0;
    for (const match of paragraph.matchAll(/\S+/gu)) {
      const [word] = match;
      const separator = paragraph.slice(previousWordEnd, match.index);
      previousWordEnd = match.index + word.length;
      const candidate = line ? line + separator + word : word;
      if (context.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }

      if (line) yield line;
      line = "";
      if (!splitLongWords || context.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }

      for (const character of characters(word)) {
        if (line && context.measureText(line + character).width > maxWidth) {
          yield line;
          line = "";
        }
        line += character;
      }
    }
    yield line;
  }
}

function trailingEllipsis(context, line, maxWidth) {
  let shortened = line;
  if (context.measureText(`${line}…`).width > maxWidth) {
    shortened = "";
    for (const character of characters(line)) {
      const candidate = shortened + character;
      if (context.measureText(`${candidate}…`).width > maxWidth) break;
      shortened = candidate;
    }
  }
  return `${shortened.trimEnd()}…`;
}

function layoutPhotoLines(context, text, maxWidth) {
  const lineCount = text.split(/\s+/u, MAX_PHOTO_LINES).length;
  const lines = [];
  let hasOverflow = false;
  for (const line of wrapLines(context, text, maxWidth, { splitLongWords: false })) {
    if (!line) continue;
    if (lines.length === lineCount) {
      if (text.includes("\n")) return layoutPhotoLines(context, text.replaceAll("\n", " "), maxWidth);
      hasOverflow = true;
      break;
    }
    lines.push(line);
  }

  while (lines.length < lineCount) {
    const wordsByLine = lines.map((line) => line.split(/\s+/u));
    const longest = wordsByLine.reduce((best, words, index) => words.length > wordsByLine[best].length ? index : best, 0);
    const words = wordsByLine[longest];
    const count = Math.min(words.length, lineCount - lines.length + 1);
    const rows = [];
    for (let index = 0; index < count; index += 1) {
      const start = Math.round((index * words.length) / count);
      const end = Math.round(((index + 1) * words.length) / count);
      rows.push(words.slice(start, end).join(" "));
    }
    lines.splice(longest, 1, ...rows);
  }

  return lines.map((line, index) => {
    const endsEarly = (hasOverflow && index === lineCount - 1) || context.measureText(line).width > maxWidth;
    return endsEarly ? trailingEllipsis(context, line, maxWidth) : line;
  });
}

function drawShade(context, width, height, top, bottom) {
  const fade = height * 0.17;
  const start = Math.max(0, top - fade);
  const end = Math.min(height, bottom + fade);
  const band = end - start;
  const color = `rgba(12, 19, 16, ${PHOTO_SHADE})`;
  const transparent = "rgba(12, 19, 16, 0)";
  const gradient = context.createLinearGradient(0, start, 0, end);
  gradient.addColorStop(0, transparent);
  gradient.addColorStop((top - start) / band, color);
  gradient.addColorStop((bottom - start) / band, color);
  gradient.addColorStop(1, transparent);
  context.fillStyle = gradient;
  context.fillRect(0, start, width, band);
}

export function renderPhoto(canvas, image, { text, opaque, logo }) {
  const context = canvas.getContext("2d");
  const { width, height } = canvas;
  const left = width * 0.08;
  context.clearRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  if (!image || opaque) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
  }
  if (image) {
    const { naturalWidth, naturalHeight } = image;
    const scale = Math.max(width / naturalWidth, height / naturalHeight);
    const cropWidth = width / scale;
    const cropHeight = height / scale;
    const cropLeft = (naturalWidth - cropWidth) / 2;
    const cropTop = (naturalHeight - cropHeight) / 2;
    context.drawImage(image, cropLeft, cropTop, cropWidth, cropHeight, 0, 0, width, height);
  }
  if (logo) {
    const scale = Math.min((width * 0.2) / logo.naturalWidth, (height * 0.06) / logo.naturalHeight);
    const logoWidth = logo.naturalWidth * scale;
    const logoHeight = logo.naturalHeight * scale;
    context.drawImage(logo, left, height * 0.94 - logoHeight, logoWidth, logoHeight);
  }

  const label = text.trim().toUpperCase();
  if (!label) return;

  const maxWidth = width - 2 * left;
  context.save();
  context.font = PHOTO_TEXT_FONT;
  context.textBaseline = "middle";
  const lines = layoutPhotoLines(context, label, maxWidth);
  const textHeight = lines.length * PHOTO_LINE_HEIGHT;
  const anchorHeight = Math.min(lines.length, PHOTO_TOP_ANCHOR_LINES) * PHOTO_LINE_HEIGHT;
  const top = (height * 5) / 8 - anchorHeight / 2;

  if (image) {
    drawShade(context, width, height, top, top + textHeight);
    context.shadowColor = "rgba(8, 14, 11, 0.52)";
    context.shadowBlur = PHOTO_TEXT_SIZE * 0.13;
  }
  context.fillStyle = image ? "#fffdf8" : "#000";
  lines.forEach((line, index) => {
    context.fillText(line, left, top + PHOTO_LINE_HEIGHT * (index + 0.5));
  });
  context.restore();
}

export function layoutTextSheets(canvas, text) {
  const label = text.trim();
  if (!label) return [];

  const context = canvas.getContext("2d");
  const linesPerPage = Math.floor((canvas.height * 0.84) / SHEET_LINE_HEIGHT);
  const pages = [];
  let page = [];
  context.save();
  context.font = SHEET_FONT;
  for (const line of wrapLines(context, label, canvas.width * 0.84)) {
    if (page.length === linesPerPage) {
      pages.push(page);
      page = [];
    }
    page.push(line);
  }
  context.restore();
  pages.push(page);
  return pages;
}

export function renderTextSheet(canvas, lines) {
  const context = canvas.getContext("2d");
  const { width, height } = canvas;
  context.save();
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.font = SHEET_FONT;
  context.fillStyle = "#000";
  context.textAlign = "center";
  context.textBaseline = "middle";
  const firstLine = (height - (lines.length - 1) * SHEET_LINE_HEIGHT) / 2;
  lines.forEach((line, index) => {
    context.fillText(line, width / 2, firstLine + index * SHEET_LINE_HEIGHT);
  });
  context.restore();
}
