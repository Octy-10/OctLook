/**
 * Word documents: read whole, checked to be Office Open XML, laid out by
 * docx-preview, which is loaded on first use only.
 */
import { assetUrl } from "./ipc";

/** A ZIP local file header: every .docx starts with one. */
const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** An OLE compound file: a .docx saved with a password (or an old .doc renamed). */
const OLE = [0xd0, 0xcf, 0x11, 0xe0];

const startsWith = (data: ArrayBuffer, signature: number[]) => {
  const head = new Uint8Array(data, 0, Math.min(signature.length, data.byteLength));
  return signature.every((byte, i) => head[i] === byte);
};

export async function readDocx(path: string): Promise<ArrayBuffer> {
  const response = await fetch(assetUrl(path));
  if (!response.ok) throw new Error("文件读取失败");
  const data = await response.arrayBuffer();
  if (startsWith(data, ZIP)) return data;
  // Anything else is ciphertext: a password, or a company's file-encryption software
  // that decrypts only for Word and WPS.
  throw new Error(startsWith(data, OLE) ? "文档设有打开密码，请用 Word 或 WPS 打开" : "文档已被加密软件保护，请用 Word 或 WPS 打开");
}

/** Lays `data` out as pages, styles included, in a new element. */
export async function renderDocx(data: ArrayBuffer): Promise<HTMLElement> {
  const { renderAsync } = await import("docx-preview");
  const out = document.createElement("div");
  await renderAsync(data, out, undefined, {
    className: "docx",
    // Images and fonts as data: URLs, which the CSP allows (and nothing to revoke).
    useBase64URL: true,
    // Embedded HTML would arrive as a same-origin iframe: never.
    renderAltChunks: false,
    renderComments: false,
    renderChanges: false,
  });
  return out;
}
