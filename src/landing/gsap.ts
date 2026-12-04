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
 * Fades up every [data-reveal] element inside `scope` as it scrolls into view.
 * Without JS or with reduced motion the elements simply stay visible.
 */
export function useReveal(scope: RefObject<HTMLElement | null>) {
  useGSAP(
    () => {
      const q = gsap.utils.selector(scope);
      const mm = gsap.matchMedia(scope);
      mm.add(MOTION_OK, () => {
        const items = q("[data-reveal]");
        if (items.length === 0) return;
        // opacity, not autoAlpha: hidden-until-scrolled content must stay reachable by screen readers.
        gsap.set(items, { opacity: 0, y: 28 });
        ScrollTrigger.batch(items, {
          start: "top 90%",
          once: true,
          interval: 0.1,
          batchMax: 4,
          onEnter: (batch) =>
            gsap.to(batch, {
              opacity: 1,
              y: 0,
              duration: 0.7,
              ease: "power3.out",
              stagger: 0.08,
              overwrite: true,
            }),
        });
      });
    },
    { scope },
  );
}

export { gsap, ScrollTrigger, useGSAP };
