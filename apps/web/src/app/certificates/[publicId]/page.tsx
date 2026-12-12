import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { pick, translator } from "@/lib/i18n";
import { API_URL } from "@/lib/server/session";
import type { Certificate } from "@/lib/types";

/** Server-rendered so a shared link opens fast on slow connections and works without JavaScript. */
async function load(publicId: string): Promise<Certificate | null> {
  if (!/^[a-z2-9]{12}$/.test(publicId)) return null;
  const res = await fetch(`${API_URL}/api/v1/public/certificates/${publicId}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Certificate lookup failed (${res.status})`);
  return (await res.json()) as Certificate;
}

export async function generateMetadata({ params }: PageProps<"/certificates/[publicId]">): Promise<Metadata> {
  const c = await load((await params).publicId);
  return {
    title: c ? `${c.displayName} · ${c.snapshot.track.title.en}` : "Certificate",
    robots: { index: false },
  };
}

export default async function Page({ params }: PageProps<"/certificates/[publicId]">) {
  const c = await load((await params).publicId);
  if (!c) notFound();
  const locale = (await cookies()).get("sw_locale")?.value === "ur" ? "ur" : "en";
  const t = translator(locale);
  const s = c.snapshot;
  const g = c.learningGain;
  const pct = (v: number | null) => (v === null ? "—" : String(Math.round(v * 100)));
  const date = (d: string) => new Date(d).toLocaleDateString(locale === "ur" ? "ur-PK" : "en-GB");

  return (
    <article className={`card certificate ${c.valid ? "" : "revoked"}`}>
      <p className={`alert ${c.valid ? "ok" : "error"}`}>
        {c.valid ? t("cert_verified") : t("cert_revoked")}
        {!c.valid && c.revokedReason ? ` — ${c.revokedReason}` : ""}
      </p>
      <h1>{c.displayName}</h1>
      <p>{t("cert_completed")}</p>
      <h2>{pick(s.track.title, locale)}</h2>
      <p className="muted">
        {s.track.subject} · {s.track.level} · r{s.track.revision}
        {s.cohort ? ` · ${s.cohort}` : ""}
      </p>
      <p>{t("cert_issued_by", { issuer: s.issuer, date: date(c.issuedAt) })}</p>
      <p>
        {t("cert_evidence", {
          passed: s.evidence.stepsPassed,
          total: s.evidence.stepsTotal,
          reviewed: s.evidence.reviewedSubmissions,
        })}
      </p>
      {g.status === "measured" ? (
        <>
          <p>
            <strong>
              {t("cert_gain", { gain: g.normalizedGain === null ? "—" : g.normalizedGain.toFixed(2) })}
            </strong>
          </p>
          <p className="muted">{t("cert_scores", { pre: pct(g.pre), post: pct(g.post) })}</p>
        </>
      ) : (
        <p className="muted">{t("cert_gain_pending")}</p>
      )}
      <p className="muted small-text" dir="ltr">
        ID {c.publicId}
      </p>
    </article>
  );
}
