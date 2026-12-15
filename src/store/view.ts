import { create } from "zustand";
import { persist } from "zustand/middleware";

import { initialView, type View } from "../lib/viewport";

export type Backdrop = "dark" | "light" | "checker";
const BACKDROPS: Backdrop[] = ["dark", "light", "checker"];
export type Theme = "system" | "dark" | "light";

/** Side panels share one slot: opening one replaces the other. */
export type Panel = "info" | "edit" | "text";

interface ViewState {
  view: View;
  /** Fit-to-window scale for the current content, published by the stage. */
  fitScale: number;
  /** The page on show (1-based), within `pages`, the current document's count. */
  page: number;
  pages: number;
  backdrop: Backdrop;
  theme: Theme;
  filmstrip: boolean;
  panel: Panel | null;
  picker: boolean;
  setView(update: Partial<View> | ((v: View) => View)): void;
  /** A new document on stage, of `pages` pages: back to its first, fitted. */
  resetView(pages?: number): void;
  setFitScale(scale: number): void;
  /** Turns to `page`, kept within the document. */
  setPage(page: number): void;
  cycleBackdrop(): void;
  setBackdrop(backdrop: Backdrop): void;
  setTheme(theme: Theme): void;
  toggle(flag: "filmstrip" | "picker"): void;
  setPanel(panel: Panel | null): void;
  togglePanel(panel: Panel): void;
}

export const useViewState = create<ViewState>()(
  persist(
    (set) => ({
      view: initialView(),
      fitScale: 1,
      page: 1,
      pages: 1,
      backdrop: "dark",
      theme: "system",
      filmstrip: true,
      panel: null,
      picker: false,
      setView: (update) => set((s) => ({ view: typeof update === "function" ? update(s.view) : { ...s.view, ...update } })),
      resetView: (pages = 1) => set({ view: initialView(), page: 1, pages }),
      setFitScale: (fitScale) => set({ fitScale }),
      setPage: (page) => set((s) => ({ page: Math.min(Math.max(1, page), s.pages), view: initialView() })),
      cycleBackdrop: () => set((s) => ({ backdrop: BACKDROPS[(BACKDROPS.indexOf(s.backdrop) + 1) % BACKDROPS.length] })),
      setBackdrop: (backdrop) => set({ backdrop }),
      setTheme: (theme) => set({ theme }),
      toggle: (flag) => set((s) => ({ [flag]: !s[flag] })),
      setPanel: (panel) => set({ panel }),
      togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
    }),
    {
      name: "octlook.preferences",
      version: 1,
      // v0 stored `info: boolean` instead of `panel`.
      migrate: ({ info, ...rest }: any) => ({ ...rest, panel: info ? "info" : null }),
      // Extracted text belongs to one image, so its panel never reopens on launch.
      partialize: ({ backdrop, theme, filmstrip, panel }) => ({ backdrop, theme, filmstrip, panel: panel === "text" ? null : panel }),
    },
  ),
);

// Every window (main, Space previews) keeps these preferences: one changed in
// any of them, say the theme, applies in all of them at once.
window.addEventListener("storage", (event) => {
  if (event.key === useViewState.persist.getOptions().name) void useViewState.persist.rehydrate();
});
