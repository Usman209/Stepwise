"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox, Field, Loading, useAction } from "@/components/ui";
import { api } from "@/lib/api";

export default function AdminPage() {
  const { t, me, reloadMe } = useApp();
  const router = useRouter();
  const action = useAction();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");

  if (me === undefined) return <Loading />;
  if (!me) return <p className="alert error">{t("err_session")}</p>;
  const mine = me.institutions.filter((i) => me.isPlatformAdmin || i.roles.includes("inst_admin"));

  return (
    <section>
      <h1>{t("institutions")}</h1>
      <ul className="list card">
        {mine.length === 0 && <li className="muted">{t("none")}</li>}
        {mine.map(({ institution }) => (
          <li key={institution.id}>
            <Link href={`/admin/${institution.id}`}>{institution.name}</Link>{" "}
            <span className="muted">/{institution.slug}</span>
          </li>
        ))}
      </ul>
      {me.isPlatformAdmin && (
        <form
          className="card"
          style={{ marginTop: "1rem" }}
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              const inst = await api<{ id: string }>("/institutions", { method: "POST", body: { name, slug } });
              await reloadMe();
              router.push(`/admin/${inst.id}`);
            });
          }}
        >
          <h2 style={{ marginTop: 0 }}>{t("new_institution")}</h2>
          <ErrorBox error={action.error} />
          <div className="grid2">
            <Field label={t("name")}>
              <input required minLength={2} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={t("slug")} hint="a-z, 0-9, -">
              <input
                required
                dir="ltr"
                pattern="[a-z0-9](?:[a-z0-9\-]{0,78}[a-z0-9])?"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
              />
            </Field>
          </div>
          <button disabled={action.busy}>{t("create")}</button>
        </form>
      )}
    </section>
  );
}
