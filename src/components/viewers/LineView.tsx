import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { TextLines } from "../../hooks/useTextLines";
import styles from "./viewers.module.css";

/** Row height (px), as `.code` sets it. */
const LINE_HEIGHT = 20;
/** Space above the first line and below the last (px). */
const PAD = 12;
/** Rows drawn beyond each edge of the view, so a quick scroll shows no gap. */
const OVERSCAN = 20;
/** Browsers stop near 33.5 million px of element height: taller texts scroll proportionally through this much. */
const MAX_HEIGHT = 16_000_000;

/**
 * Lines with their numbers, only those in view in the page (as code editors
 * do), so a file of any length scrolls as lightly as a short one.
 */
export function LineView({ count, longest, lines }: { count: number; longest: number; lines: TextLines }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [view, setView] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() => setView(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const content = count * LINE_HEIGHT + PAD * 2;
  const height = Math.min(content, MAX_HEIGHT);
  // Content px per px scrolled: 1, unless the text is taller than an element can be.
  const ratio = height > view ? (content - view) / (height - view) : 1;
  const top = scroll * ratio;
  const first = Math.max(0, Math.floor((top - PAD) / LINE_HEIGHT) - OVERSCAN);
  const last = Math.min(count - 1, Math.ceil((top + view - PAD) / LINE_HEIGHT) + OVERSCAN);

  // Proportional scrolling would make a wheel notch skip dozens of lines: it moves the usual distance through the text instead.
  useEffect(() => {
    const el = ref.current!;
    if (ratio <= 1) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      const px = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * LINE_HEIGHT : e.deltaY;
      el.scrollTop += px / ratio;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ratio]);

  const { request } = lines;
  useEffect(() => {
    request(first, last);
  }, [request, first, last]);

  const digits = String(count).length;
  const rows = [];
  for (let i = first; i <= last; i++) {
    const text = lines.line(i);
    rows.push(
      <div key={i} className={styles.row}>
        <span className={styles.num} style={{ width: `${digits}ch` }}>
          {i + 1}
        </span>
        {lines.html && text !== undefined ? <span dangerouslySetInnerHTML={{ __html: text }} /> : <span>{text}</span>}
      </div>,
    );
  }

  return (
    <div ref={ref} className={styles.code} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
      {/* Gutter, gaps and the longest line, so the width is known before every line is read. */}
      <div style={{ height, minWidth: `calc(${digits + longest}ch + 56px)` }}>
        <div className={styles.rows} style={{ top: scroll - top + PAD + first * LINE_HEIGHT }}>
          {rows}
        </div>
      </div>
    </div>
  );
}
