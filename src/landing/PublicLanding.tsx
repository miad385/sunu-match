import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";

import { Footer } from "./Footer";
import { Header } from "./Header";
import { HomePage } from "./HomePage";
import { LegalPage } from "./LegalPage";
import { PricingPage } from "./PricingPage";
import { RoadmapPage } from "./RoadmapPage";
import { I18nProvider } from "./i18n";
import { MotionProvider } from "./motion";
import type { Billing } from "./pricing";
import "./landing.css";

function PublicPage() {
  const { hash, pathname } = useLocation();
  const [billing, setBilling] = useState<Billing>("monthly");

  useEffect(() => {
    const targetId = hash ? hash.slice(1) : pathname === "/demo" ? "demo-interactive" : "";
    const anchor = targetId ? document.getElementById(targetId) : null;
    if (anchor) anchor.scrollIntoView({ behavior: "smooth" });
    else window.scrollTo(0, 0);
  }, [hash, pathname]);

  const page = pathname === "/tarifs"
    ? <PricingPage billing={billing} onBillingChange={setBilling} />
    : pathname === "/roadmap" ? <RoadmapPage />
      : pathname === "/mentions-legales" ? <LegalPage kind="legal" />
        : pathname === "/confidentialite" ? <LegalPage kind="privacy" /> : <HomePage />;

  return (
    <div className="sunumatch-landing min-h-dvh">
      <Header />
      <main id="contenu">
        {page}
      </main>
      <Footer />
    </div>
  );
}

/** Affiche l'accueil public et ses pages de tarifs et de feuille de route. */
export default function PublicLanding() {
  return (
    <I18nProvider>
      <MotionProvider>
        <PublicPage />
      </MotionProvider>
    </I18nProvider>
  );
}
