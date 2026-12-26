import { usePageMeta } from "./i18n";

import { AfricaSection } from "./AfricaSection";
import { Comparison } from "./Comparison";
import { Features } from "./Features";
import { FinalCta } from "./FinalCta";
import { Hero } from "./Hero";
import { HowItWorks } from "./HowItWorks";
import { LiveSection } from "./LiveSection";
import { Platform } from "./Platform";
import { PricingPreview } from "./PricingPreview";
import { RealMatch } from "./RealMatch";
import { RoadmapPreview } from "./RoadmapPreview";
import { TrustMarquee } from "./TrustMarquee";

// Sections stay in page order: ScrollTriggers must be created top to bottom (the pinned one adds height).
export function HomePage() {
  usePageMeta("home");
  return (
    <>
      <Hero />
      <TrustMarquee />
      <RealMatch />
      <Platform />
      <HowItWorks />
      <Features />
      <LiveSection />
      <AfricaSection />
      <Comparison />
      <PricingPreview />
      <RoadmapPreview />
      <FinalCta />
    </>
  );
}
