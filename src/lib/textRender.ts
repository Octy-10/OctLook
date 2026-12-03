/**
 * Text rendering for the text viewer, loaded on first use so image-only
 * sessions never pay for the highlighter or the Markdown parser.
 * Every HTML string returned here is safe to inject.
 */

/** Above this size highlighting costs more than it helps: shown as plain text. */
const HIGHLIGHT_LIMIT = 512 << 10;

/** Extensions highlight.js doesn't know, written in a language it does. */
const ALIASES: Record<string, string> = { xmp: "xml", ass: "ini", ssa: "ini" };

/** Syntax-highlighted HTML for each line of `text`, the language picked from the file extension; null to show it plain. */
export async function highlightLines(text: string, extension: string): Promise<string[] | null> {
  if (text.length > HIGHLIGHT_LIMIT) return null;
  const { default: hljs } = await import("highlight.js/lib/common");
  const name = ALIASES[extension.toLowerCase()] ?? extension;
  // highlight.js escapes the source itself.
  return hljs.getLanguage(name) ? splitLines(hljs.highlight(text, { language: name }).value) : null;
}

/** Highlighted HTML cut at its line breaks, each line closing the spans still open and the next reopening them. */
function splitLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let line = "";
  let last = 0;
  for (const { 0: tag, index } of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    line += html.slice(last, index);
    last = index + tag.length;
    if (tag === "\n") {
      lines.push(line + "</span>".repeat(open.length));
      line = open.join("");
    } else {
      if (tag === "</span>") open.pop();
      else open.push(tag);
      line += tag;
    }
  }
  lines.push(line + html.slice(last));
  return lines;
}

let purifier: Promise<typeof import("dompurify").default> | null = null;

/** DOMPurify, configured once: images may only be inline data, never fetched from the network. */
function getPurifier() {
  purifier ??= import("dompurify").then(({ default: DOMPurify }) => {
    DOMPurify.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName === "IMG" && !node.getAttribute("src")?.startsWith("data:")) node.removeAttribute("src");
    });
    return DOMPurify;
  });
  return purifier;
}

/** Markdown as sanitised HTML: scripts, handlers, styles and remote images are stripped. */
export async function renderMarkdown(text: string): Promise<string> {
  const [{ marked }, DOMPurify] = await Promise.all([import("marked"), getPurifier()]);
  const html = await marked.parse(text, { gfm: true });
  return DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "iframe"], FORBID_ATTR: ["style"] });
}
