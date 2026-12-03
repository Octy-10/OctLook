import { useCallback, useEffect, useMemo, useReducer, useState } from "react";

import { api, type TextIndex } from "../lib/ipc";
import { highlightLines } from "../lib/textRender";

/** Up to this size a file is read whole, so it can be highlighted and Markdown rendered; larger ones a page at a time. */
const WHOLE_LIMIT = 1 << 20;
/** Pages kept in memory; past this the one farthest from the newest is dropped. */
const CACHE_PAGES = 64;

export interface TextLines {
  /** Line `i` (0-based) as text, or as highlighted HTML when `html`; undefined while its page loads. */
  line(i: number): string | undefined;
  html: boolean;
  /** Small enough to be read whole: `text` arrives, so Markdown can be rendered. */
  whole: boolean;
  /** Some line was cut short, being too long to lay out. */
  clipped: boolean;
  /** The whole text, for files small enough to be read whole; null otherwise or until read. */
  text: string | null;
  /** Lines `first`…`last` are about to be shown: loads their pages. */
  request(first: number, last: number): void;
}

/** The lines of the text file at `path`, small files whole and highlighted, large ones a page at a time. */
export function useTextLines(path: string, index: TextIndex, extension: string): TextLines {
  const whole = index.size <= WHOLE_LIMIT;
  const pages = useMemo(() => ({ loaded: new Map<number, string[]>(), loading: new Set<number>() }), [path, index]);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [clipped, setClipped] = useState(false);
  const [all, setAll] = useState<{ lines: string[]; text: string; html: string[] | null } | null>(null);

  useEffect(() => {
    setClipped(false);
    setAll(null);
    if (!whole) return;
    let alive = true;
    void api.readTextLines(path, 0, index.size, index.encoding).then(async ({ lines, clipped }) => {
      if (!alive) return;
      const text = lines.join("\n");
      setClipped(clipped);
      setAll({ lines, text, html: null }); // plain first, highlighted once its module has loaded
      const html = await highlightLines(text, extension);
      if (alive && html) setAll({ lines, text, html });
    });
    return () => {
      alive = false;
    };
  }, [path, index, whole, extension]);

  const request = useCallback(
    (first: number, last: number) => {
      if (whole) return;
      const { pageLines } = index;
      for (let page = Math.floor(first / pageLines); page <= Math.floor(last / pageLines); page++) {
        if (pages.loaded.has(page) || pages.loading.has(page)) continue;
        pages.loading.add(page);
        const end = index.pages[page + 1] ?? index.size;
        api
          .readTextLines(path, index.pages[page], end, index.encoding)
          .then(({ lines, clipped }) => {
            if (pages.loaded.size >= CACHE_PAGES) {
              const far = [...pages.loaded.keys()].reduce((a, b) => (Math.abs(b - page) > Math.abs(a - page) ? b : a));
              pages.loaded.delete(far);
            }
            // A page's text ends at the next page's first line: drop the empty piece after its last break.
            pages.loaded.set(page, lines.slice(0, Math.min(pageLines, index.lines - page * pageLines)));
            if (clipped) setClipped(true);
            refresh();
          })
          .catch(() => {}) // left unloaded: asked for again on the next scroll
          .finally(() => pages.loading.delete(page));
      }
    },
    [whole, pages, path, index],
  );

  const line = (i: number) =>
    whole ? (all?.html?.[i] ?? all?.lines[i]) : pages.loaded.get(Math.floor(i / index.pageLines))?.[i % index.pageLines];
  return { line, html: !!all?.html, whole, clipped, text: all?.text ?? null, request };
}
