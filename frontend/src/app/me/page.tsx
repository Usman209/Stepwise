"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/app-provider";
import { ErrorBox, Field, Loading, useAction, useLoad } from "@/components/ui";
import { api, request } from "@/lib/api";
import type { Locale, Me } from "@/lib/types";
import { useRouter } from "next/navigation";

export default function ProfilePage() {
  const { me } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (me === null) router.replace("/login?next=/me");
  }, [me, router]);
  if (!me) return <Loading />;
  return <Profile me={me} />;
}

function Profile({ me }: { me: Me }) {
  const { t, reloadMe, logout } = useApp();
  const router = useRouter();
  const action = useAction();
  const [form, setForm] = useState({
    displayName: me.displayName,
    locale: me.locale,
    certNameConsent: me.certNameConsent,
  });
  const [saved, setSaved] = useState(false);

  return (
    <section className="stack">
      <h1>{t("profile")}</h1>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void action.run(async () => {
            const updated = await api<Me>("/me", { method: "PATCH", body: form });
            await request("/bff/locale", { method: "POST", body: { locale: updated.locale } });
            await reloadMe();
            setSaved(true);
            router.refresh();
          });
        }}
      >
        <ErrorBox error={action.error} />
        {saved && <p className="alert ok">{t("saved")}</p>}
        <p className="muted">{me.email}</p>
        <Field label={t("display_name")}>
          <input
            required
            maxLength={80}
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          />
        </Field>
        <Field label={t("locale_pref")}>
          <select value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value as Locale })}>
            <option value="en">English</option>
            <option value="ur">اردو</option>
          </select>
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={form.certNameConsent}
            onChange={(e) => setForm({ ...form, certNameConsent: e.target.checked })}
          />
          {t("cert_consent")}
        </label>
        <button disabled={action.busy}>{t("save")}</button>
      </form>

      <div className="card">
        <h2>{t("your_institutions")}</h2>
        {me.institutions.length === 0 ? (
          <p className="muted">{t("none")}</p>
        ) : (
          <ul className="list">
            {me.institutions.map(({ institution, roles }) => (
              <li key={institution.id} className="row">
                <strong>{institution.name}</strong>
                {roles.map((r) => (
                  <span key={r} className="badge">
                    {t(`role_${r}`)}
                  </span>
                ))}
                <span className="spacer" />
                {roles.includes("inst_admin") && <Link href={`/admin/${institution.id}`}>{t("members")}</Link>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <button className="danger" onClick={() => void logout(true)}>
        {t("logout_all")}
      </button>

      <YourData />
    </section>
  );
}

/** Privacy: download everything, see who viewed your work, delete the account. */
function YourData() {
  const { t, logout } = useApp();
  const router = useRouter();
  const exporting = useAction();
  const deleting = useAction();
  const log = useLoad(
    (signal) => api<{ viewedAt: string; viewer: string | null }[]>("/me/access-log", { signal }),
    [],
  );
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  return (
    <div className="card">
      <h2>{t("your_data")}</h2>
      <p className="muted">{t("your_data_intro")}</p>
      <ErrorBox error={exporting.error} />
      <button
        type="button"
        className="secondary"
        disabled={exporting.busy}
        onClick={() =>
          void exporting.run(async () => {
            const data = await api<unknown>("/me/export");
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "stepwise-export.json";
            a.click();
            URL.revokeObjectURL(url);
          })
        }
      >
        {t("download_data")}
      </button>

      <h3>{t("access_log")}</h3>
      <ErrorBox error={log.error} />
      {log.data?.length === 0 && <p className="muted">{t("access_log_none")}</p>}
      {log.data && log.data.length > 0 && (
        <ul className="list">
          {log.data.map((r, i) => (
            <li key={i}>
              {t("access_log_row", { who: r.viewer ?? "—", when: new Date(r.viewedAt).toLocaleString() })}
            </li>
          ))}
        </ul>
      )}

      <details>
        <summary className="danger-text">{t("delete_account")}</summary>
        <p>{t("delete_account_intro")}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!confirm(t("delete_account_confirm"))) return;
            void deleting.run(async () => {
              await api("/me", {
                method: "DELETE",
                body: password ? { password } : { confirmation },
              });
              await logout().catch(() => undefined);
              router.replace("/");
            });
          }}
        >
          <ErrorBox error={deleting.error} />
          <Field label={t("password")}>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label={t("delete_google_confirm")}>
            <input dir="ltr" value={confirmation} placeholder="DELETE MY ACCOUNT" onChange={(e) => setConfirmation(e.target.value)} />
          </Field>
          <button className="danger" disabled={deleting.busy || (!password && !confirmation)}>
            {t("delete_account")}
          </button>
        </form>
      </details>
    </div>
  );
}
