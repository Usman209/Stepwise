"use client";

import { useApp } from "@/components/app-provider";
import { ReviewCard } from "@/components/review-card";
import { ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import type { ReviewItem } from "@/lib/types";

export default function PeerReviewsPage() {
  const { t } = useApp();
  const { data, error, reload } = useLoad((signal) => api<ReviewItem[]>("/me/peer-reviews", { signal }), []);
  return (
    <section>
      <h1>{t("peer_reviews")}</h1>
      <p className="muted">{t("peer_reviews_intro")}</p>
      <ErrorBox error={error} />
      {!data ? !error && <Loading /> : data.length === 0 ? <p>{t("review_empty")}</p> : null}
      {data?.map((r) => <ReviewCard key={r.id} item={r} onDone={reload} />)}
    </section>
  );
}
