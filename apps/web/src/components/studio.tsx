"use client";

import Link from "next/link";
import { useApp } from "@/components/app-provider";
import { Loading } from "@/components/ui";
import type { Me } from "@/lib/types";

/** Scope value for platform-catalog content (no institution). */
export const PLATFORM_SCOPE = "platform";

export interface StudioScope {
  id: string;
  name: string;
}

/** Where this user may author: institutions where they are staff, plus the platform catalog for super-admins. */
export function studioScopes(me: Me, platformName: string): StudioScope[] {
  return [
    ...me.institutions
      .filter((i) => i.roles.some((r) => r !== "learner"))
      .map((i) => ({ id: i.institution.id, name: i.institution.name })),
    ...(me.isPlatformAdmin ? [{ id: PLATFORM_SCOPE, name: platformName }] : []),
  ];
}

export const scopeOf = (institutionId: string | null) => institutionId ?? PLATFORM_SCOPE;
export const studioHome = (institutionId: string | null) =>
  `/studio?scope=${encodeURIComponent(scopeOf(institutionId))}`;

/** Question banks of a scope (7a.3). */
export const poolsHome = (institutionId: string | null) =>
  `/studio/pools?scope=${encodeURIComponent(scopeOf(institutionId))}`;

/**
 * Wraps every studio page. Hides the studio from learners and signed-out users. This is
 * convenience only: the API checks edit rights on every request.
 */
export function StudioGuard({ children }: { children: React.ReactNode }) {
  const { t, me } = useApp();
  if (me === undefined) return <Loading />;
  if (me === null) {
    return (
      <p className="alert error">
        {t("err_session")} <Link href="/login?next=/studio">{t("nav_login")}</Link>
      </p>
    );
  }
  if (!studioScopes(me, t("platform_catalog")).length) {
    return <p className="alert error">{t("err_forbidden")}</p>;
  }
  return <>{children}</>;
}

/** Studio → track → project → step. The last item is the current page. */
export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  const { t } = useApp();
  return (
    <nav aria-label={t("breadcrumb")} className="crumbs">
      <ol>
        {items.map((c, i) => (
          <li key={i}>
            {c.href && i < items.length - 1 ? (
              <Link href={c.href}>{c.label}</Link>
            ) : (
              <span aria-current={i === items.length - 1 ? "page" : undefined}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
