import { useEffect, useRef, useState, type MouseEvent } from "react";

import { renderDocx } from "../../lib/docx";
import type { DocumentSource } from "../../lib/source";
import { StageError } from "../stage/overlays";
import styles from "./viewers.module.css";

type Docx = Extract<DocumentSource, { kind: "document" }>;

/** Room around the pages (CSS px), kept in step with `.docx` in viewers.module.css. */
const PAD = 24;

/** A Word document as pages, shrunk to the window's width when it is narrower. */
export function DocxView({ source }: { source: Docx }) {
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = body.current;
    const box = scroller.current;
    if (!host || !box) return;
    let alive = true;
    let observer: ResizeObserver | undefined;
    setError(null);
    renderDocx(source.data).then(
      (pages) => {
        if (!alive) return;
        host.style.zoom = "1";
        host.replaceChildren(pages);
        // The widest page, as laid out at full size.
        const width = Math.max(1, ...Array.from(pages.querySelectorAll<HTMLElement>("section.docx"), (page) => page.offsetWidth));
        observer = new ResizeObserver(() => {
          host.style.zoom = String(Math.min(1, (box.clientWidth - 2 * PAD) / width));
        });
        observer.observe(box);
      },
      (e: unknown) => alive && setError(e instanceof Error ? e.message : "文档内容无法解析"),
    );
    return () => {
      alive = false;
      observer?.disconnect();
      host.replaceChildren();
    };
  }, [source]);

  // Links never navigate the viewer away; a bookmark scrolls the pages only (not the window).
  const onClick = (e: MouseEvent) => {
    const link = (e.target as Element).closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href") ?? "";
    const target = href.startsWith("#") && body.current?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`);
    const box = scroller.current;
    if (target && box) box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - PAD;
  };

  if (error) return <StageError message={error} />;
  return (
    <div ref={scroller} className={styles.docx} onClick={onClick}>
      <div ref={body} />
    </div>
  );
}
