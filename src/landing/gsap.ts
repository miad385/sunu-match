import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { RefObject } from "react";

// Registered once, in the browser only: nothing from GSAP runs during server rendering.
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
}

/** Every entrance and scroll animation is created only when this query matches. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/**
 * Keeps sections visible immediately without hiding content at opacity: 0
 * before ScrollTrigger fires, avoiding blank sections on Netlify/PWA.
 */
export function useReveal(_scope: RefObject<HTMLElement | null>) {
  // No opacity: 0 hiding trap: every section renders at 100% visibility immediately.
}

export { gsap, ScrollTrigger, useGSAP };
