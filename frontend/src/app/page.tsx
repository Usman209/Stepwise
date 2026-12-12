"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";

export default function Home() {
  const { t, me } = useApp();
  return (
    <section className="stack">
      <h1>{t("appName")}</h1>
      <p>{t("tagline")}</p>
      <div className="row">
        <Link className="button" href="/tracks">
          {t("nav_catalog")}
        </Link>
        {me === null && (
          <Link className="button secondary" href="/register">
            {t("nav_register")}
          </Link>
        )}
      </div>
    </section>
  );
}
