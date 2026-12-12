"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox, Field, useAction } from "@/components/ui";
import { api } from "@/lib/api";

export default function JoinPage() {
  const { t, me } = useApp();
  const router = useRouter();
  const action = useAction();
  const [code, setCode] = useState("");
  if (me === null)
    return (
      <p>
        <Link href={`/login?next=${encodeURIComponent("/join")}`}>{t("nav_login")}</Link>
      </p>
    );
  return (
    <section style={{ maxWidth: 420 }}>
      <h1>{t("join_class")}</h1>
      <p className="muted">{t("join_intro")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const r = await api<{ enrollmentId: string }>("/cohorts/join", { method: "POST", body: { code } });
            router.push(`/learn/${r.enrollmentId}`);
          });
        }}
      >
        <ErrorBox error={action.error} />
        <Field label={t("join_code")}>
          <input
            required
            dir="ltr"
            autoCapitalize="characters"
            autoComplete="off"
            inputMode="text"
            placeholder="K7QM-3XRT"
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </Field>
        <button disabled={action.busy}>{t("join")}</button>
      </form>
    </section>
  );
}
