"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox, Loading, useAction, useLoad } from "@/components/ui";
import { api } from "@/lib/api";
import type { InstitutionRole } from "@/lib/types";

interface Preview {
  institution: { id: string; name: string };
  role: InstitutionRole;
  emailRestricted: boolean;
  expiresAt: string;
}

export function InviteView({ token }: { token: string }) {
  const { t, me, reloadMe } = useApp();
  const path = `/invitations/${encodeURIComponent(token)}`;
  const { data, error } = useLoad((signal) => api<Preview>(path, { signal }), [path]);
  const action = useAction();
  const [done, setDone] = useState(false);
  const here = `/invite/${encodeURIComponent(token)}`;

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const name = data.institution.name;

  return (
    <div className="card narrow stack">
      <h1>{t("invite_join", { name, role: t(`role_${data.role}`) })}</h1>
      {data.emailRestricted && <p className="muted">{t("invite_email_only")}</p>}
      <ErrorBox error={action.error} />
      {done ? (
        <p className="alert ok">{t("invite_accepted", { name })}</p>
      ) : me ? (
        <button
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await api(`${path}/accept`, { method: "POST" });
              await reloadMe();
              setDone(true);
            })
          }
        >
          {t("invite_accept")}
        </button>
      ) : me === null ? (
        <>
          <p>{t("invite_sign_in_first")}</p>
          <div className="row">
            <Link className="button" href={`/register?invite=${encodeURIComponent(token)}`}>
              {t("sign_up")}
            </Link>
            <Link className="button secondary" href={`/login?next=${encodeURIComponent(here)}`}>
              {t("sign_in")}
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}
