import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";

import { useTextLines } from "../../hooks/useTextLines";
import { assetUrl } from "../../lib/ipc";
import type { DocumentSource } from "../../lib/source";
import { renderMarkdown } from "../../lib/textRender";
import { useCurrentEntry } from "../../store/library";
import { LineView } from "./LineView";
import styles from "./viewers.module.css";

type Text = Extract<DocumentSource, { kind: "text" }>;

/** Code and plain text of any size with line numbers; Markdown and HTML rendered, with a toggle back to their source. */
export function TextView({ source }: { source: Text }) {
  const { index } = source;
  const entry = useCurrentEntry();
  const path = entry?.path ?? "";
  const lines = useTextLines(path, index, path.slice(path.lastIndexOf(".") + 1));
  const page = source.meta.format === "HTML";
  // Markdown needs the whole text, which only small files are read as.
  const markdown = source.meta.format === "Markdown" && lines.whole;
  const [raw, setRaw] = useState(false);
  const rendered = (markdown || page) && !raw;
  const [article, setArticle] = useState("");

  useEffect(() => {
    if (!rendered || !markdown || lines.text === null) return;
    let alive = true;
    void renderMarkdown(lines.text).then((html) => alive && setArticle(html));
    return () => {
      alive = false;
    };
  }, [rendered, markdown, lines.text]);

  return (
    <div className={styles.text}>
      <header className={styles.textBar}>
        <span>{source.meta.format}</span>
        <span>{index.encoding}</span>
        {!rendered && (
          <>
            <span>{index.lines.toLocaleString()} 行</span>
            {lines.clipped && <span className={styles.warn}>超长行已截断显示</span>}
          </>
        )}
        {(markdown || page) && (
          <button className={styles.toggle} onClick={() => setRaw(!raw)}>
            {raw ? "预览" : "源码"}
          </button>
        )}
      </header>
      {rendered && page ? (
        // Its scripts run, but sandboxed: no access to the app, its storage or its window.
        <iframe className={styles.page} src={assetUrl(path)} sandbox="allow-scripts" referrerPolicy="no-referrer" title={entry?.name} />
      ) : rendered ? (
        <article
          className={styles.markdown}
          dangerouslySetInnerHTML={{ __html: article }}
          // Links would navigate the app window itself: they open in the browser instead.
          onClick={(e) => {
            const link = (e.target as Element).closest("a");
            if (!link) return;
            e.preventDefault();
            if (/^https?:/.test(link.href)) void openUrl(link.href);
          }}
        />
      ) : (
        <LineView key={path} count={index.lines} longest={index.longest} lines={lines} />
      )}
    </div>
  );
}
