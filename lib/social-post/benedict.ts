import type { SocialPostSpecialInput } from "./types";

export const BENEDICT_FORMATS = [
  { id: "feed", label: "Single post · 4:5" },
  { id: "carousel", label: "Carousel · 4:5" },
  { id: "story", label: "Story · 9:16" },
  { id: "reel", label: "Reel cover · 9:16" },
] as const;

export type BenedictFormat = typeof BENEDICT_FORMATS[number]["id"];
export const BENEDICT_PALETTE = { charcoal: "#222222", orange: "#E45D1D", white: "#FFFFFF" } as const;
export const BENEDICT_MAX_SPECIALS = 6;

type RenderInput = {
  format: BenedictFormat;
  headline: string;
  businessName: string;
  tagline?: string;
  specials: SocialPostSpecialInput[];
  photoSrc?: string;
  logo?: File;
  titleFont?: File;
  bodyFont?: File;
  usePreviewFont: boolean;
};

const ARIMO = "/fonts/social-post/Arimo-Variable.ttf";
const PREVIEW = "/fonts/social-post/OoohBaby-Regular.ttf";
const fonts = new Map<string, Promise<FontFace>>();

function bundledFont(name: string, path: string, descriptors?: FontFaceDescriptors) {
  const existing = fonts.get(name);
  if (existing) return existing;
  const pending = new FontFace(name, `url(${path})`, descriptors).load().then((face) => {
    document.fonts.add(face);
    return face;
  }).catch((error) => {
    fonts.delete(name);
    throw error;
  });
  fonts.set(name, pending);
  return pending;
}

async function loadUploadedFont(file: File, name: string): Promise<FontFace> {
  if (file.size > 4 * 1024 * 1024 || !/\.(otf|ttf)$/i.test(file.name)) {
    throw new Error("Attach a TTF or OTF font no larger than 4 MB.");
  }
  try {
    return await new FontFace(name, await file.arrayBuffer()).load();
  } catch {
    throw new Error(`Could not load the font ${file.name}. Try another TTF or OTF file.`);
  }
}

async function readImage(source: string | Blob, label: string): Promise<HTMLImageElement> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const img = new Image();
    if (typeof source === "string" && /^https?:/i.test(source)) img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error(`Could not read the ${label}. Try uploading it again.`);
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

const { charcoal, orange, white } = BENEDICT_PALETTE;
const rgb = [[34, 34, 34], [228, 93, 29], [255, 255, 255]] as const;
const matrix = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// Palette-map pixels after compositing, so anti-aliasing and uploaded art cannot
// introduce off-palette colors. Dither only the photograph to preserve texture.
function lockPalette(ctx: CanvasRenderingContext2D, photo?: { x: number; y: number; w: number; h: number }) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const p = image.data;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (rgb.some(([r, g, b]) => p[i] === r && p[i+1] === g && p[i+2] === b)) continue;
      const grain = photo && x >= photo.x && x < photo.x + photo.w && y >= photo.y && y < photo.y + photo.h
        ? (matrix[(y & 3) * 4 + (x & 3)] - 7.5) * 9 : 0;
      let choice = rgb[0] as readonly number[];
      let best = Infinity;
      for (const candidate of rgb) {
        const r = p[i] + grain - candidate[0];
        const g = p[i+1] + grain - candidate[1];
        const b = p[i+2] + grain - candidate[2];
        const distance = 0.33 * r * r + 0.52 * g * g + 0.15 * b * b;
        if (distance < best) { best = distance; choice = candidate; }
      }
      p[i] = choice[0]; p[i+1] = choice[1]; p[i+2] = choice[2];
    }
  }
  ctx.putImageData(image, 0, 0);
}

function linesFor(ctx: CanvasRenderingContext2D, text: string, width: number, max: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = "";
    for (const char of Array.from(word)) {
      if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ""; }
      line += char;
    }
    if (lines.length >= max) break;
  }
  if (line) lines.push(line);
  if (lines.length > max) {
    lines.length = max;
    let last = lines[max - 1];
    while (last && ctx.measureText(last + "…").width > width) last = Array.from(last).slice(0, -1).join("");
    lines[max - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function textBlock(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number,
  font: string, size: number, lineHeight: number, maxLines: number, color: string, center = false, bold = false) {
  ctx.font = `${bold ? 700 : 400} ${size}px "${font}"`;
  ctx.textAlign = center ? "center" : "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  const lines = linesFor(ctx, text, width, maxLines);
  lines.forEach((line, i) => ctx.fillText(line, x, y + size * 0.9 + i * lineHeight));
  return lines.length * lineHeight;
}

function drawPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement,
  x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 43);
  ctx.clip();
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale, sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
  ctx.strokeStyle = white;
  ctx.lineWidth = 4;
  ctx.stroke();
}

export async function renderBenedictPost(input: RenderInput): Promise<Blob[]> {
  if (!input.titleFont && !input.usePreviewFont) throw new Error("Attach your Benedict font or select the preview font.");
  if (input.logo && (input.logo.size > 4 * 1024 * 1024 || !/\.(png|svg)$/i.test(input.logo.name))) {
    throw new Error("Choose a PNG or SVG logo no larger than 4 MB.");
  }
  const [title, body, photo, logo] = await Promise.all([
    input.titleFont ? loadUploadedFont(input.titleFont, `Benedict-${crypto.randomUUID()}`) : bundledFont("RotahrSocialPreview", PREVIEW),
    input.bodyFont ? loadUploadedFont(input.bodyFont, `Condensed-${crypto.randomUUID()}`) : bundledFont("RotahrSocialArimo", ARIMO, { weight: "400 700" }),
    input.photoSrc ? readImage(input.photoSrc, "photo") : null,
    input.logo ? readImage(input.logo, "logo") : null,
  ]);
  if (input.titleFont) document.fonts.add(title);
  if (input.bodyFont) document.fonts.add(body);
  const vertical = input.format === "story" || input.format === "reel";
  const panels = input.format === "carousel"
    ? [null, ...input.specials.slice(0, BENEDICT_MAX_SPECIALS)]
    : [null];
  const isCarousel = input.format === "carousel";
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = vertical ? 1920 : 1350;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error("Image generation is not available in this browser.");
  try {
    const result: Blob[] = [];
    for (const [index, special] of panels.entries()) {
      ctx.fillStyle = charcoal;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      let y = input.format === "reel" ? 430 : vertical ? 250 : 76;
      if (logo && index === 0) {
        const factor = Math.min(152 / logo.naturalWidth, 104 / logo.naturalHeight);
        const w = logo.naturalWidth * factor, h = logo.naturalHeight * factor;
        ctx.drawImage(logo, (1080 - w) / 2, y + (104 - h) / 2, w, h);
        y += 126;
      }
      const heading = (special?.title || input.headline || "Today's Specials").trim().slice(0, 90) || "Today's Specials";
      y += textBlock(ctx, heading, 540, y, 900, title.family, 116, 114, 2, orange, true) + 35;
      const showDetails = input.format !== "reel" && (!isCarousel || Boolean(special));
      const items = special ? [special] : input.specials.slice(0, BENEDICT_MAX_SPECIALS);
      const split = Boolean(photo && index === 0 && showDetails && items.length);
      const footerY = input.format === "reel" ? 1372 : vertical ? 1512 : 1195;
      let photoArea: { x: number; y: number; w: number; h: number } | undefined;
      if (photo && index === 0) {
        photoArea = split
          ? { x: -46, y, w: 388, h: Math.max(260, footerY - y - 54) }
          : { x: 122, y, w: 836, h: Math.max(235, footerY - y - 106) };
        drawPhoto(ctx, photo, photoArea.x, photoArea.y, photoArea.w, photoArea.h);
        if (!split) y += photoArea.h + 35;
      }
      if (showDetails && items.length) {
        const x = split ? 390 : 108;
        const width = split ? 620 : 864;
        const row = Math.min(special ? 250 : 190, Math.floor((footerY - y - 45) / items.length));
        for (const item of items) {
          ctx.fillStyle = white;
          ctx.fillRect(x, y, width, 2);
          let lineY = y + 14;
          if (!special) lineY += textBlock(ctx, item.title.slice(0, 80).toUpperCase(), x, lineY, width, body.family, 35, 40, 1, white, false, !input.bodyFont) + 2;
          const availableLines = Math.max(1, Math.min(special ? 5 : 3, Math.floor((y + row - lineY - 8) / 37)));
          if (item.description) textBlock(ctx, item.description.slice(0, 210), x, lineY, width, body.family, 32, 37, availableLines, white);
          y += row;
        }
      } else if (input.tagline?.trim()) {
        textBlock(ctx, input.tagline.trim().slice(0, 100), 540, Math.min(y, footerY - 107), 840, body.family, 39, 46, 2, white, true);
      }
      // The footer label stays within the centered profile-grid crop on Reel covers.
      ctx.font = `400 36px "${body.family}"`;
      const footer = linesFor(ctx, input.businessName.trim().slice(0, 90) || "Our Place", 762, 1)[0];
      const pill = Math.ceil(ctx.measureText(footer).width) + 110;
      const pillX = input.format === "reel" ? (1080 - pill) / 2 : 56;
      ctx.fillStyle = white;
      ctx.beginPath(); ctx.roundRect(pillX, footerY, pill, 63, 32); ctx.fill();
      textBlock(ctx, footer, pillX + pill / 2, footerY + 11, pill - 54, body.family, 36, 43, 1, charcoal, true);
      if (isCarousel) textBlock(ctx, `${index + 1} / ${panels.length}`, 950, footerY + 12, 120, body.family, 30, 36, 1, white, true);
      lockPalette(ctx, photoArea);
      result.push(await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG export failed.")), "image/png")));
    }
    return result;
  } finally {
    if (input.titleFont) document.fonts.delete(title);
    if (input.bodyFont) document.fonts.delete(body);
  }
}
