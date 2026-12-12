"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { ReviewCard } from "@/components/review-card";
import { ErrorBox, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import type { ReviewItem } from "@/lib/types";

/** Every pending submission this teacher may review: their classes and self-paced learners on their tracks. */
export default function TeacherReviewsPage() {
  const { t } = useApp();
  const { data, error, reload } = useLoad((signal) => api<ReviewItem[]>("/submissions", { signal }), []);
  return (
    <section>
      <Link href="/teach">← {t("teach")}</Link>
      <h1>{t("review_queue")}</h1>
      <ErrorBox error={error} />
      {!data ? !error && <Loading /> : data.length === 0 ? <p>{t("review_empty")}</p> : null}
      {data?.map((r) => <ReviewCard key={r.id} item={r} onDone={reload} />)}
    </section>
  );
}
