import { Link } from "react-router-dom";
import { useI18n, usePageMeta } from "./i18n";

/** Mentions légales ou politique de confidentialité, dans la langue du visiteur. */
export function LegalPage({ kind }: { kind: "legal" | "privacy" }) {
  const { t, lang } = useI18n();
  usePageMeta(kind);
  const doc = t[kind];
  return (
    <section className="shell max-w-3xl py-16" aria-labelledby="legal-title">
      <h1 id="legal-title" className="text-4xl font-extrabold">{doc.title}</h1>
      <div className="mt-8 space-y-6">
        {doc.sections.map((s) => (
          <div key={s.title}>
            <h2 className="font-sans text-lg font-semibold tracking-normal">{s.title}</h2>
            <p className="mt-2 text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </div>
      <p className="mt-10 text-sm">
        <Link to={kind === "legal" ? "/confidentialite" : "/mentions-legales"} className="underline underline-offset-4">
          {kind === "legal" ? t.footer.privacy : t.footer.legal}
        </Link>
        {" · "}
        <Link to="/" className="underline underline-offset-4">{lang === "fr" ? "Accueil" : "Home"}</Link>
      </p>
    </section>
  );
}
