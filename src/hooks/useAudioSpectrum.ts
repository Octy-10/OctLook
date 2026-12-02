import { useEffect, type RefObject } from "react";

/** Bands per side: the spectrum is mirrored, bass in the middle, treble towards both ends. */
const BANDS = 20;
/** Width the bars span (CSS px): half the canvas, within these bounds, so it grows with the window but never sprawls. */
const MIN_WIDTH = 237;
const MAX_WIDTH = 640;
/** Bars are never taller than this share of the width they span. */
const MAX_ASPECT = 0.4;
/** FFT bins (~23 Hz each at 48 kHz) spread over the bands logarithmically, as we hear pitch: ~50 Hz to ~16 kHz. */
const FIRST_BIN = 2;
const LAST_BIN = 700;

/** An element can be routed through Web Audio only once: its graph is kept for as long as it lives. */
const graphs = new WeakMap<HTMLMediaElement, { ctx: AudioContext; analyser: AnalyserNode }>();

function graphOf(el: HTMLMediaElement) {
  let graph = graphs.get(el);
  if (!graph) {
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.75;
    ctx.createMediaElementSource(el).connect(analyser);
    analyser.connect(ctx.destination);
    graphs.set(el, (graph = { ctx, analyser }));
  }
  return graph;
}

/** First bin of each band, plus the end of the last. */
const EDGES = Array.from({ length: BANDS + 1 }, (_, i) =>
  Math.round(FIRST_BIN * (LAST_BIN / FIRST_BIN) ** (i / BANDS)),
);

/** Share of the decibel range below which a band reads as silent, so quiet bands rest instead of all standing tall. */
const FLOOR = 0.3;

/** Band levels (0–1): the mean of each band's bins, above the floor and eased so peaks stand out. */
function levels(bins: Uint8Array) {
  return EDGES.slice(0, -1).map((from, i) => {
    const to = Math.max(from + 1, EDGES[i + 1]);
    let sum = 0;
    for (let b = from; b < to; b++) sum += bins[b];
    return Math.max(0, (sum / (to - from) / 255 - FLOOR) / (1 - FLOOR)) ** 1.5;
  });
}

/** Mirrored bars centred in a `w` × `h` canvas, fading towards the ends; a row of dots when silent. */
function draw(g: CanvasRenderingContext2D, w: number, h: number, bands: number[]) {
  g.clearRect(0, 0, w, h);
  const span = Math.min(w, Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, w / 2)));
  const step = span / (BANDS * 2);
  const bar = step / 2;
  const tall = Math.min(h, span * MAX_ASPECT);
  const left = (w - span) / 2 + bar / 2;
  for (let i = 0; i < BANDS * 2; i++) {
    const band = i < BANDS ? BANDS - 1 - i : i - BANDS;
    const height = bar + bands[band] * (tall - bar);
    g.globalAlpha = 1 - 0.7 * (band / BANDS) ** 1.5;
    g.beginPath();
    g.roundRect(left + i * step, (h - height) / 2, bar, height, bar / 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/**
 * Draws the live spectrum of `audio` on `canvas` (in the canvas's CSS colour).
 * The element must set `crossOrigin`, or Web Audio would play it silent.
 * Drawing stops once playback has paused and the bars have settled.
 */
export function useAudioSpectrum(audio: RefObject<HTMLAudioElement | null>, canvas: RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const el = audio.current;
    const cv = canvas.current;
    const g = cv?.getContext("2d");
    if (!el || !cv || !g) return;

    const { ctx, analyser } = graphOf(el);
    const bins = new Uint8Array(analyser.frequencyBinCount);

    let frame = 0;
    const render = () => {
      const dpr = devicePixelRatio;
      const { clientWidth: w, clientHeight: h } = cv;
      const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
      if (cv.width !== pw || cv.height !== ph) [cv.width, cv.height] = [pw, ph];
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = getComputedStyle(cv).color; // follows the theme

      analyser.getByteFrequencyData(bins);
      const bands = levels(bins);
      draw(g, w, h, bands);
      frame = el.paused && Math.max(...bands) < 0.01 ? 0 : requestAnimationFrame(render);
    };
    const start = () => {
      void ctx.resume();
      if (!frame) frame = requestAnimationFrame(render);
    };

    // Resized while paused: redraw the resting bars to the new size.
    const resized = new ResizeObserver(() => frame || render());
    resized.observe(cv);
    el.addEventListener("play", start);
    if (el.paused) render();
    else start();
    return () => {
      resized.disconnect();
      el.removeEventListener("play", start);
      cancelAnimationFrame(frame);
      // Only once the element is gone for good (not on StrictMode's rehearsal unmount).
      if (!el.isConnected) {
        graphs.delete(el);
        void ctx.close();
      }
    };
  }, [audio, canvas]);
}
