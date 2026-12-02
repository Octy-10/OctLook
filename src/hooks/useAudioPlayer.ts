import { useEffect, useState, type RefObject } from "react";

const EVENTS = ["play", "pause", "timeupdate", "durationchange", "seeked"] as const;

/** Playback state of `audio`, kept in step with the element, plus the commands the player offers. */
export function useAudioPlayer(audio: RefObject<HTMLAudioElement | null>) {
  const [state, setState] = useState({ playing: false, time: 0, duration: 0 });

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const sync = () =>
      setState({ playing: !el.paused, time: el.currentTime, duration: Number.isFinite(el.duration) ? el.duration : 0 });
    EVENTS.forEach((e) => el.addEventListener(e, sync));
    sync();
    return () => EVENTS.forEach((e) => el.removeEventListener(e, sync));
  }, [audio]);

  return {
    ...state,
    toggle() {
      const el = audio.current;
      if (el) void (el.paused ? el.play() : el.pause());
    },
    /** Jumps to `share` (0–1) of the track. */
    seek(share: number) {
      const el = audio.current;
      if (el && state.duration) el.currentTime = Math.min(1, Math.max(0, share)) * state.duration;
    },
  };
}
