import { useRef, useState, type FocusEvent } from "react";
import { Play } from "lucide-react";

import type { DocumentSource } from "../../lib/source";
import { StageError } from "../stage/overlays";
import { AudioPlayer } from "./AudioPlayer";
import styles from "./viewers.module.css";

type Media = Extract<DocumentSource, { kind: "video" | "audio" }>;

/** Plays what the WebView can decode; other codecs arrive with the FFmpeg pipeline. */
export function MediaView({ source }: { source: Media }) {
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  // Videos autoplay: hidden until the first pause, so it never flashes on open.
  const [paused, setPaused] = useState(false);
  const play = () => void video.current?.play();
  if (failed) return <StageError message={`暂不支持播放此${source.kind === "video" ? "视频" : "音频"}的编码（${source.meta.format}）`} />;

  if (source.kind === "audio") return <AudioPlayer key={source.url} src={source.url} onError={() => setFailed(true)} />;

  return (
    <div className={styles.player}>
      <video
        key={source.url}
        ref={video}
        className={styles.video}
        src={source.url}
        controls
        autoPlay
        playsInline
        disablePictureInPicture
        // No ⋮ menu (download, speed, remote playback): it could never stay open, as the player never keeps focus.
        controlsList="nodownload noplaybackrate noremoteplayback"
        onError={() => setFailed(true)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        // Keys belong to the viewer (Space = next file): the player never keeps focus.
        onFocus={(e: FocusEvent<HTMLVideoElement>) => e.currentTarget.blur()}
      />
      {/* Only while paused; never takes focus, so Space keeps meaning "next file". */}
      {paused && (
        <button className={styles.play} aria-label="播放" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={play}>
          <Play size={26} fill="currentColor" strokeWidth={0} />
        </button>
      )}
    </div>
  );
}
