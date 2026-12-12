"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { Badge, ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { pick } from "@/lib/i18n";
import type { Page, TrackListItem } from "@/lib/types";

export default function CatalogPage() {
  const { t, locale } = useApp();
  const { data, error } = useLoad((signal) => api<Page<TrackListItem>>("/tracks", { signal }), []);
  const [extra, setExtra] = useState<TrackListItem[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const more = useAction();

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const items = [...data.items, ...extra];
  const next = cursor === undefined ? data.nextCursor : cursor;

  return (
    <section>
      <h1>{t("catalog")}</h1>
      <p className="muted">{t("catalog_intro")}</p>
      {items.length === 0 && <p>{t("none")}</p>}
      {items.map((tr) => (
        <article key={tr.id} className="card">
          <h2 style={{ marginTop: 0 }}>
            <Link href={`/tracks/${tr.id}`}>{pick(tr.title, locale)}</Link>
          </h2>
          <p>{pick(tr.summary, locale)}</p>
          <div className="row">
            <Badge>{t(`level_${tr.level}`)}</Badge>
            <Badge>{tr.subject}</Badge>
            <Badge>{tr.languages.join(" · ")}</Badge>
          </div>
        </article>
      ))}
      <ErrorBox error={more.error} />
      {next && (
        <button
          className="secondary"
          disabled={more.busy}
          onClick={() =>
            void more.run(async () => {
              const page = await api<Page<TrackListItem>>(`/tracks${qs({ cursor: next })}`);
              setExtra((x) => [...x, ...page.items]);
              setCursor(page.nextCursor);
            })
          }
        >
          {t("more")}
        </button>
      )}
    </section>
  );
}
