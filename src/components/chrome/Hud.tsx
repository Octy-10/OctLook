import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Crop,
  PenLine,
  Pipette,
  Save,
  ScanText,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";

import { editActions } from "../../lib/actions";
import { isNeutral } from "../../lib/edits";
import { keys } from "../../lib/platform";
import { isImage, type Source } from "../../lib/source";
import { useEditState } from "../../store/edit";
import { useViewState } from "../../store/view";
import styles from "./Hud.module.css";

const ICON = { size: 16, strokeWidth: 1.75 };

/** How long the pointer rests before the capsule fades out. */
export const HUD_IDLE_MS = 1400;

function Tool(props: { label: string; tip?: string; onClick(): void; active?: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      className={styles.tool}
      data-tip={props.tip && keys(props.tip)}
      aria-label={props.label}
      data-active={props.active || undefined}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

const Divider = () => <span className={styles.divider} />;

/**
 * Floating, auto-hiding control capsule. It carries only the primary tools;
 * the settings menu and the zoom level live in the title bar.
 */
export function Hud({ source, hidden }: { source: Source | null; hidden: boolean }) {
  // Narrow selectors: the capsule must not re-render on every pan frame.
  const turned = useViewState((s) => s.view.rotation !== 0 || s.view.flipX || s.view.flipY);
  const pages = useViewState((s) => s.pages);
  const picker = useViewState((s) => s.picker);
  const panel = useViewState((s) => s.panel);
  const { toggle, togglePanel } = useViewState.getState();
  const cropping = useEditState((s) => s.draft !== null);
  const annotating = useEditState((s) => s.tool !== null);
  const edited = useEditState((s) => s.crop !== null || s.annotations.length > 0 || !isNeutral(s.adjust)) || turned;
  // Only images have tools: no empty capsule over video, text or fonts.
  if (!isImage(source)) return null;

  return (
    <Capsule hidden={hidden}>
      <Tool label="裁剪" tip="裁剪  X" onClick={editActions.toggleCrop} active={cropping}>
        <Crop {...ICON} />
      </Tool>
      <Tool label="标注" tip="标注  A" onClick={editActions.toggleAnnotate} active={annotating}>
        <PenLine {...ICON} />
      </Tool>
      <Tool label="调色" tip="调色  E" onClick={() => togglePanel("edit")} active={panel === "edit"}>
        <SlidersHorizontal {...ICON} />
      </Tool>
      <Tool label="取色器" tip="取色器  C" onClick={() => toggle("picker")} active={picker}>
        <Pipette {...ICON} />
      </Tool>
      <Tool label="提取文字" tip="提取文字  O" onClick={editActions.toggleExtractText} active={panel === "text"}>
        <ScanText {...ICON} />
      </Tool>
      {edited && (
        <Tool label="重置全部编辑" tip="重置全部编辑  Ctrl R" onClick={editActions.reset}>
          <Undo2 {...ICON} />
        </Tool>
      )}
      {pages > 1 && (
        <>
          <Divider />
          <Pager />
        </>
      )}
      <Divider />
      <Tool label="另存为" tip="另存为  Ctrl S" onClick={editActions.export}>
        <Save {...ICON} />
      </Tool>
    </Capsule>
  );
}

/** Only the pager, for a preview window's multi-page PDF: a preview has no editing tools. */
export function PageHud({ hidden }: { hidden: boolean }) {
  const pages = useViewState((s) => s.pages);
  return (
    pages > 1 && (
      <Capsule hidden={hidden}>
        <Pager />
      </Capsule>
    )
  );
}

/** The floating capsule; it never fades out from under a pointer resting on it. */
function Capsule({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      className={styles.hud}
      data-hidden={(hidden && !hovered) || undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** Previous page, "n / total", next page. */
function Pager() {
  const page = useViewState((s) => s.page);
  const pages = useViewState((s) => s.pages);
  const { setPage } = useViewState.getState();
  return (
    <>
      <Tool label="上一页" tip="上一页  ↑" onClick={() => setPage(page - 1)} disabled={page <= 1}>
        <ChevronUp {...ICON} />
      </Tool>
      <span className={styles.pages}>
        {page} / {pages}
      </span>
      <Tool label="下一页" tip="下一页  ↓" onClick={() => setPage(page + 1)} disabled={page >= pages}>
        <ChevronDown {...ICON} />
      </Tool>
    </>
  );
}
