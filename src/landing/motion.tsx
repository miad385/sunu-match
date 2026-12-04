import { Pause, Play } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useI18n } from "./i18n";
import { cn } from "./utils";

type MotionValue = { playing: boolean; toggle: () => void };

const MotionContext = createContext<MotionValue>({ playing: false, toggle: () => {} });

/** One switch for every looping animation (scan, clock, marquee, pulsing dot). */
export function MotionProvider({ children }: { children: ReactNode }) {
  const [playing, setPlaying] = useState(false);

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => {
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    document.documentElement.dataset["motion"] = playing ? "playing" : "paused";
    return () => { delete document.documentElement.dataset["motion"]; };
  }, [playing]);

  const toggle = useCallback(() => setPlaying((p) => !p), []);
  const value = useMemo(() => ({ playing, toggle }), [playing, toggle]);

  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}

export function useMotion() {
  return useContext(MotionContext);
}

export function MotionToggle({ className }: { className?: string }) {
  const { t } = useI18n();
  const { playing, toggle } = useMotion();
  const Icon = playing ? Pause : Play;
  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        "glass inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-medium text-foreground transition-colors hover:bg-surface-2",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {playing ? t.common.pauseMotion : t.common.playMotion}
    </button>
  );
}
