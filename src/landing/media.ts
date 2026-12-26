/**
 * Registre central des médias de la vitrine publique.
 * Les images fixes (.jpg) et données calibrées (.json) sont importées statiquement
 * pour garantir le bundling dans /assets/* (HTTP 200). Seuls les clips .mp4 réellement
 * utilisés par la vitrine sont chargés via import.meta.glob (sinon ~11 Mo morts).
 */
import demoFollowImg from "./assets/media/demo-follow.jpg";
import demoRawImg from "./assets/media/demo-raw.jpg";
import demoTrackedImg from "./assets/media/demo-tracked.jpg";
import featRawImg from "./assets/media/feat-raw.jpg";
import featTeamsImg from "./assets/media/feat-teams.jpg";
import featTrackingImg from "./assets/media/feat-tracking.jpg";
import featWideImg from "./assets/media/feat-wide.jpg";

const videoModules = import.meta.glob(
  [
    "./assets/media/demo-raw.mp4",
    "./assets/media/demo-tracked.mp4",
    "./assets/media/demo-follow.mp4",
    "./assets/media/feat-raw.mp4",
    "./assets/media/feat-tracking.mp4",
    "./assets/media/feat-wide.mp4",
  ],
  {
    eager: true,
    import: "default",
  },
) as Record<string, string>;

/**
 * Les .mp4 sont exclus de Git : un déploiement fait depuis un poste qui ne les a
 * pas les perdait (vidéos de l'accueil muettes). On les sert donc aussi depuis un
 * dossier public en ligne (bucket Supabase `landing-media`, ou VITE_LANDING_MEDIA_URL).
 * Si le fichier manque aussi en ligne, la vitrine affiche l'image fixe (voir RealMatch).
 */
const REMOTE_MEDIA_BASE: string | undefined =
  (import.meta.env.VITE_LANDING_MEDIA_URL as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_URL
    ? `${String(import.meta.env.VITE_SUPABASE_URL).replace(/\/$/, "")}/storage/v1/object/public/landing-media`
    : undefined);

function resolveMp4(stem: string): string | undefined {
  return videoModules[`./assets/media/${stem}.mp4`] ?? (REMOTE_MEDIA_BASE ? `${REMOTE_MEDIA_BASE}/${stem}.mp4` : undefined);
}

export const LANDING_MEDIA = {
  "demo-raw": { img: demoRawImg, mp4: resolveMp4("demo-raw") },
  "demo-tracked": { img: demoTrackedImg, mp4: resolveMp4("demo-tracked") },
  "demo-follow": { img: demoFollowImg, mp4: resolveMp4("demo-follow") },
  "feat-raw": { img: featRawImg, mp4: resolveMp4("feat-raw") },
  "feat-teams": { img: featTeamsImg, mp4: resolveMp4("feat-raw") },
  "feat-tracking": { img: featTrackingImg, mp4: resolveMp4("feat-tracking") },
  "feat-wide": { img: featWideImg, mp4: resolveMp4("feat-wide") },
} as const;

export type LandingMediaName = keyof typeof LANDING_MEDIA;
