/**
 * Registre central des médias de la vitrine publique.
 * Les images fixes (.jpg) et données calibrées (.json) sont importées statiquement
 * pour garantir le bundling dans /assets/* (HTTP 200). Les clips .mp4 (exclus de Git)
 * sont chargés via import.meta.glob pour que la compilation CI reste verte même sans vidéo.
 */
import demoFollowImg from "./assets/media/demo-follow.jpg";
import demoRawImg from "./assets/media/demo-raw.jpg";
import demoTrackedImg from "./assets/media/demo-tracked.jpg";
import featRawImg from "./assets/media/feat-raw.jpg";
import featTeamsImg from "./assets/media/feat-teams.jpg";
import featTrackingImg from "./assets/media/feat-tracking.jpg";
import featWideImg from "./assets/media/feat-wide.jpg";
import heroImg from "./assets/media/hero.jpg";
import realRawImg from "./assets/media/real-raw.jpg";
import realTrackedImg from "./assets/media/real-tracked.jpg";

const videoModules = import.meta.glob("./assets/media/*.mp4", {
  eager: true,
  import: "default",
}) as Record<string, string>;

function resolveMp4(stem: string): string | undefined {
  return videoModules[`./assets/media/${stem}.mp4`];
}

export const LANDING_MEDIA = {
  "demo-raw": { img: demoRawImg, mp4: resolveMp4("demo-raw") },
  "demo-tracked": { img: demoTrackedImg, mp4: resolveMp4("demo-tracked") },
  "demo-follow": { img: demoFollowImg, mp4: resolveMp4("demo-follow") },
  "real-raw": { img: realRawImg, mp4: resolveMp4("real-raw") },
  "real-tracked": { img: realTrackedImg, mp4: resolveMp4("real-tracked") },
  "feat-raw": { img: featRawImg, mp4: resolveMp4("feat-raw") },
  "feat-teams": { img: featTeamsImg, mp4: resolveMp4("feat-raw") },
  "feat-tracking": { img: featTrackingImg, mp4: resolveMp4("feat-tracking") },
  "feat-wide": { img: featWideImg, mp4: resolveMp4("feat-wide") },
  hero: { img: heroImg, mp4: resolveMp4("hero") },
} as const;

export type LandingMediaName = keyof typeof LANDING_MEDIA;
