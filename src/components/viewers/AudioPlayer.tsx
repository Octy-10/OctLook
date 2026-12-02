import { useRef, type PointerEvent } from "react";
import { Pause, Play } from "lucide-react";

import { useAudioPlayer } from "../../hooks/useAudioPlayer";
import { useAudioSpectrum } from "../../hooks/useAudioSpectrum";
import { formatTime } from "../../lib/format";
import styles from "./viewers.module.css";

/** Keeps the keyboard with the viewer (Space = next file): nothing here takes focus. */
const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();

/** The live spectrum, filling the space over the controls (play, seekable progress, time) at the bottom; the title bar already names the file. */
export function AudioPlayer({ src, onError }: { src: string; onError(): void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const spectrum = useRef<HTMLCanvasElement>(null);
  const { playing, time, duration, toggle, seek } = useAudioPlayer(audio);
  useAudioSpectrum(audio, spectrum);

  const seekAt = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    seek((e.clientX - left) / width);
  };

  return (
    <div className={styles.audio}>
      {/* Readable by Web Audio, which would otherwise play it silent. */}
      <audio ref={audio} src={src} autoPlay crossOrigin="anonymous" onError={onError} />
      <canvas ref={spectrum} className={styles.spectrum} aria-hidden />
      <div className={styles.audioRow}>
        <button className={styles.audioPlay} aria-label={playing ? "暂停" : "播放"} tabIndex={-1} onMouseDown={keepFocus} onClick={toggle}>
          {playing ? <Pause size={14} fill="currentColor" strokeWidth={0} /> : <Play size={14} fill="currentColor" strokeWidth={0} />}
        </button>
        <div
          className={styles.progress}
          role="slider"
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          onMouseDown={keepFocus}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekAt(e);
          }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && seekAt(e)}
        >
          <div style={{ width: `${duration ? (time / duration) * 100 : 0}%` }} />
        </div>
        <span className={styles.audioTime}>
          {formatTime(time)} / {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}
