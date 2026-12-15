import type { PDFDocumentProxy } from "pdfjs-dist";

import { loadFont } from "./font";
import { readDocx } from "./docx";
import { api, assetUrl, frameUrl, type DecodeMeta, type FontInfo, type Frame, type TextIndex } from "./ipc";
import { openPdfLazy } from "./pdf";

interface Common {
  meta: DecodeMeta;
  dispose(): void;
}

/** An image (or design file) ready to be put on the editing stage. */
export type ImageSource =
  | (Common & { kind: "image"; url: string; width: number; height: number })
  | (Common & { kind: "vector"; image: HTMLImageElement; width: number; height: number })
  | (Common & { kind: "bitmap"; bitmap: ImageBitmap; width: number; height: number })
  | (Common & { kind: "pdf"; doc: PDFDocumentProxy; pages: number });

/** Everything else gets a read-only viewer of its own. */
export type DocumentSource =
  | (Common & { kind: "video"; url: string })
  | (Common & { kind: "audio"; url: string })
  | (Common & { kind: "text"; index: TextIndex })
  | (Common & { kind: "font"; family: string; info: FontInfo | null })
  | (Common & { kind: "document"; data: ArrayBuffer });

export type Source = ImageSource | DocumentSource;

const IMAGE_KINDS = new Set<Source["kind"]>(["image", "vector", "bitmap", "pdf"]);
export const isImage = (source: Source | null): source is ImageSource => !!source && IMAGE_KINDS.has(source.kind);

const metaOf = ({ header: { kind: _k, mime: _m, width: _w, height: _h, ...meta } }: Frame): DecodeMeta => meta;

/** `svg` reads the document's text, for an SVG only. */
async function decodedImage(url: string, meta: DecodeMeta, dispose: () => void, svg?: () => Promise<string>): Promise<ImageSource> {
  const img = new Image();
  img.decoding = "async";
  img.crossOrigin = "anonymous"; // keeps canvases readable for the colour picker
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    dispose();
    throw new Error("WebView 无法解码此图像", { cause: e });
  }
  // Unreadable, an SVG is drawn as a still at the size the WebView reports, as before.
  const text = await svg?.().catch(() => "");
  // Vector images without intrinsic size report 0 × 0.
  const [width, height] = (text && svgSize(text)) || [img.naturalWidth || 1024, img.naturalHeight || 1024];
  // SVG is drawn by the stage itself: as an <img> the WebView re-rasterises the whole vector at every zoom step.
  // An animated one stays an <img>, the only way it plays (a canvas holds a single frame).
  return text !== undefined && !ANIMATION.test(text)
    ? { kind: "vector", image: img, width, height, meta, dispose }
    : { kind: "image", url, width, height, meta, dispose };
}

/** SMIL elements or CSS keyframes: animations an <img> plays (scripts never run there). */
const ANIMATION = /<(?:animate|animateTransform|animateMotion|set)[\s/>]|@keyframes/;

/**
 * The size an SVG declares: its width and height in px, else its viewBox. With
 * no size of its own (viewBox only, as many tools export) an <img> reports
 * 300 × 150 or nothing at all.
 */
function svgSize(text: string): [number, number] | null {
  const root = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!root) return null;
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  const px = (value?: string) => Number(value && /^\s*([\d.]+)\s*(?:px)?\s*$/.exec(value)?.[1]) || 0;
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? [];
  const ratio = box.length === 4 && box[2] > 0 && box[3] > 0 ? box[2] / box[3] : 0;
  let [w, h] = [px(attr("width")), px(attr("height"))];
  if (ratio && w && !h) h = w / ratio;
  if (ratio && h && !w) w = h * ratio;
  if (!w || !h) [w, h] = ratio ? [box[2], box[3]] : [0, 0];
  return w && h ? [w, h] : null;
}

function nativeSource(path: string, meta: DecodeMeta): Promise<Source> {
  const none = () => {};
  switch (meta.category) {
    case "video":
    case "audio":
      return Promise.resolve({ kind: meta.category, url: assetUrl(path), meta, dispose: none });
    case "text":
      return api.textIndex(path).then((index) => ({ kind: "text", index, meta, dispose: none }));
    case "font":
      return loadFont(path).then(({ family, info, release }) => ({ kind: "font", family, info, meta, dispose: release }));
    case "document":
      return readDocx(path).then((data) => ({ kind: "document", data, meta, dispose: none }));
    case "image":
      return decodedImage(assetUrl(path), meta, none, svgText(meta, () => fetch(assetUrl(path)).then((r) => r.text())));
  }
}

async function load(path: string): Promise<Source> {
  const frame = await api.decode(path);
  const { header, payload } = frame;
  const meta = metaOf(frame);
  switch (header.kind) {
    case "native":
      return nativeSource(path, meta);
    case "encoded": {
      const url = frameUrl(frame); // .svgz arrives here, unzipped
      const svg = svgText(meta, () => Promise.resolve(new TextDecoder().decode(payload)));
      return decodedImage(url, meta, () => URL.revokeObjectURL(url), svg);
    }
    case "pixels": {
      const { width, height } = header as { width: number; height: number };
      const data = new Uint8ClampedArray(payload.buffer, payload.byteOffset, payload.byteLength);
      const bitmap = await createImageBitmap(new ImageData(data, width, height));
      return { kind: "bitmap", bitmap, width, height, meta, dispose: () => bitmap.close() };
    }
    case "pdf": {
      const { doc, destroy } = await openPdfLazy(payload);
      return { kind: "pdf", doc, pages: doc.numPages, meta, dispose: destroy };
    }
  }
}

const svgText = (meta: DecodeMeta, read: () => Promise<string>) => (meta.format === "SVG" ? read : undefined);

/** Decoded sources for the current file and its neighbours. */
const cache = new Map<string, Promise<Source>>();

export function getSource(path: string): Promise<Source> {
  let pending = cache.get(path);
  if (!pending) {
    pending = load(path);
    cache.set(path, pending);
    pending.catch(() => cache.delete(path));
  }
  return pending;
}

/** Releases every cached source not listed in `keep`. */
export function retainSources(keep: ReadonlySet<string>) {
  for (const [path, pending] of cache) {
    if (keep.has(path)) continue;
    cache.delete(path);
    pending.then((s) => s.dispose(), () => {});
  }
}
