"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import type { LText } from "@/lib/types";
import { useApp } from "./app-provider";

/** Loads data on mount and on `reload()`. Redirects to sign-in when the session is gone. */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const router = useRouter();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if ((e as Error).name === "AbortError") return;
        if (e instanceof ApiError && e.status === 401) {
          router.push(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
          return;
        }
        setError(e instanceof ApiError ? e : new ApiError(0, "UNKNOWN", String(e)));
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, reload, setData };
}

/** Wraps an async action with busy/error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "UNKNOWN", e instanceof Error ? e.message : String(e)));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export function ErrorBox({ error }: { error: ApiError | null | undefined }) {
  const { t } = useApp();
  if (!error) return null;
  const msg =
    error.status === 401 ? t("err_session") : error.status === 403 && !error.message ? t("err_forbidden") : error.message;
  // Validation errors carry an array; CONTENT_NOT_READY / CHECK_CONFIG_INVALID carry { issues }.
  const raw = error.details as { issues?: unknown } | unknown[] | undefined;
  const details = Array.isArray(raw)
    ? raw
    : raw && Array.isArray(raw.issues)
      ? (raw.issues as unknown[])
      : null;
  return (
    <div className="alert error" role="alert">
      <strong>{msg}</strong>
      {details && details.length > 0 && (
        <ul>
          {details.slice(0, 20).map((d, i) => (
            <li key={i}>
              <code>{describeDetail(d)}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Validation details look like { field, issues[] }; readiness issues like { code, path }. */
function describeDetail(d: unknown): string {
  if (typeof d === "string") return d;
  const o = d as { field?: string; issues?: string[]; code?: string; path?: string };
  if (o.field && Array.isArray(o.issues)) return `${o.field}: ${o.issues.join(", ")}`;
  if (o.code) return o.path ? `${o.code} · ${o.path}` : o.code;
  return JSON.stringify(d);
}

export function Loading() {
  const { t } = useApp();
  return <p className="muted">{t("loading")}</p>;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** English + optional Urdu inputs for one bilingual field. */
export function LTextInput({
  label,
  labelUr,
  value,
  onChange,
  multiline,
  maxLength,
  requireUr,
  optional,
}: {
  label: string;
  labelUr: string;
  value: LText;
  onChange: (v: LText) => void;
  multiline?: boolean;
  maxLength: number;
  requireUr?: boolean;
  optional?: boolean;
}) {
  const Tag = multiline ? "textarea" : "input";
  return (
    <div className="ltext">
      <Field label={label}>
        <Tag
          value={value.en}
          maxLength={maxLength}
          required={!optional}
          rows={multiline ? 4 : undefined}
          onChange={(e) => onChange({ ...value, en: e.target.value })}
        />
      </Field>
      <Field label={labelUr}>
        <Tag
          dir="rtl"
          lang="ur"
          value={value.ur ?? ""}
          maxLength={maxLength}
          required={requireUr}
          rows={multiline ? 4 : undefined}
          onChange={(e) => onChange({ ...value, ur: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** Drops an empty Urdu value so the API doesn't store "". */
export function cleanLText(v: LText): LText {
  return v.ur?.trim() ? { en: v.en, ur: v.ur } : { en: v.en };
}

export function Badge({ kind, children }: { kind?: string; children: React.ReactNode }) {
  return <span className={`badge ${kind ?? ""}`}>{children}</span>;
}

export function Header() {
  const { t, me, locale, setLocale, logout } = useApp();
  const staff =
    me?.isPlatformAdmin ||
    me?.institutions.some((i) => i.roles.some((r) => r !== "learner"));
  const admin = me?.isPlatformAdmin || me?.institutions.some((i) => i.roles.includes("inst_admin"));
  const teacher =
    me?.isPlatformAdmin || me?.institutions.some((i) => i.roles.some((r) => r === "teacher" || r === "inst_admin"));
  return (
    <header className="topbar">
      <nav>
        <Link href="/" className="brand">
          {t("appName")}
        </Link>
        <Link href="/tracks">{t("nav_catalog")}</Link>
        {me && <Link href="/learn">{t("nav_learning")}</Link>}
        {teacher && <Link href="/teach">{t("nav_teach")}</Link>}
        {staff && <Link href="/studio">{t("nav_studio")}</Link>}
        {admin && <Link href="/admin">{t("nav_admin")}</Link>}
        <span className="spacer" />
        <button
          type="button"
          className="link"
          lang={locale === "ur" ? "en" : "ur"}
          onClick={() => void setLocale(locale === "ur" ? "en" : "ur")}
        >
          {t("language")}
        </button>
        {me ? (
          <>
            <Link href="/me">{me.displayName}</Link>
            <button type="button" className="link" onClick={() => void logout()}>
              {t("nav_logout")}
            </button>
          </>
        ) : me === null ? (
          <>
            <Link href="/login">{t("nav_login")}</Link>
            <Link href="/register" className="button small">
              {t("nav_register")}
            </Link>
          </>
        ) : null}
      </nav>
    </header>
  );
}
