"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { request } from "@/lib/api";
import type { Locale } from "@/lib/types";
import { useApp } from "./app-provider";
import { ErrorBox, Field, useAction } from "./ui";

interface SessionUser {
  user: { id: string; displayName: string; locale: Locale; isPlatformAdmin: boolean };
}

/** After sign-in: adopt the profile's language, load /me, go on. */
function useFinishSignIn() {
  const router = useRouter();
  const { reloadMe, locale } = useApp();
  return async (res: SessionUser, next: string) => {
    if (res.user.locale !== locale) {
      await request("/bff/locale", { method: "POST", body: { locale: res.user.locale } });
    }
    await reloadMe();
    router.replace(next);
    router.refresh();
  };
}

export function LoginForm({ next }: { next: string }) {
  const { t } = useApp();
  const finish = useFinishSignIn();
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  return (
    <form
      className="card narrow"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const res = await request<SessionUser>("/bff/auth/login", {
            method: "POST",
            body: { email, password },
          });
          await finish(res, next);
        });
      }}
    >
      <h1>{t("sign_in")}</h1>
      <ErrorBox error={error} />
      <Field label={t("email")}>
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label={t("password")}>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <div className="row">
        <button disabled={busy}>{t("sign_in")}</button>
        <a className="button secondary" href="/bff/auth/google">
          {t("with_google")}
        </a>
      </div>
      <p className="muted">
        {t("no_account")} <Link href={`/register?next=${encodeURIComponent(next)}`}>{t("sign_up")}</Link>
      </p>
    </form>
  );
}

export function RegisterForm({ next, invite }: { next: string; invite?: string }) {
  const { t, locale } = useApp();
  const finish = useFinishSignIn();
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ email: "", password: "", displayName: "" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <form
      className="card narrow"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const res = await request<SessionUser>("/bff/auth/register", {
            method: "POST",
            body: { ...form, locale, ...(invite ? { inviteToken: invite } : {}) },
          });
          await finish(res, next);
        });
      }}
    >
      <h1>{t("sign_up")}</h1>
      <ErrorBox error={error} />
      <Field label={t("display_name")}>
        <input autoComplete="nickname" required maxLength={80} value={form.displayName} onChange={set("displayName")} />
      </Field>
      <Field label={t("email")}>
        <input type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
      </Field>
      <Field label={t("password")} hint={t("password_hint")}>
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          value={form.password}
          onChange={set("password")}
        />
      </Field>
      <button disabled={busy}>{t("sign_up")}</button>
      <p className="muted">
        {t("have_account")} <Link href={`/login?next=${encodeURIComponent(next)}`}>{t("sign_in")}</Link>
      </p>
    </form>
  );
}

/** Exchanges the one-time code from the Google redirect. Runs once even under StrictMode. */
export function GoogleCallback({ code, next }: { code?: string; next: string }) {
  const { t } = useApp();
  const finish = useFinishSignIn();
  const { error, run } = useAction();
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !code) return;
    started.current = true;
    void run(async () => {
      const res = await request<SessionUser>("/bff/auth/google", { method: "POST", body: { code } });
      await finish(res, next);
    });
  }, [code, next, run, finish]);

  return (
    <div className="card narrow">
      {error || !code ? (
        <>
          <ErrorBox error={error} />
          <Link href="/login">{t("sign_in")}</Link>
        </>
      ) : (
        <p>{t("signing_in")}</p>
      )}
    </div>
  );
}
