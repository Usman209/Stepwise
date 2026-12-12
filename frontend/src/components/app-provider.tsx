"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, request } from "@/lib/api";
import { translator, type Translator } from "@/lib/i18n";
import type { Locale, Me } from "@/lib/types";

interface AppState {
  locale: Locale;
  t: Translator;
  /** undefined while loading, null when signed out. */
  me: Me | null | undefined;
  reloadMe: () => Promise<void>;
  setLocale: (l: Locale) => Promise<void>;
  logout: (everywhere?: boolean) => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const t = useMemo(() => translator(locale), [locale]);

  const reloadMe = useCallback(async () => {
    try {
      setMe(await api<Me>("/me"));
    } catch {
      // Signed out (401) or API unreachable: either way, show the signed-out UI.
      setMe(null);
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<Me>("/me").then(
      (m) => live && setMe(m),
      () => live && setMe(null),
    );
    return () => {
      live = false;
    };
  }, []);

  const setLocale = useCallback(
    async (l: Locale) => {
      await request("/bff/locale", { method: "POST", body: { locale: l } });
      if (me) await api("/me", { method: "PATCH", body: { locale: l } }).catch(() => undefined);
      router.refresh();
    },
    [me, router],
  );

  const logout = useCallback(
    async (everywhere = false) => {
      await request(`/bff/auth/logout${everywhere ? "?all=1" : ""}`, { method: "POST" }).catch(
        () => undefined,
      );
      setMe(null);
      router.push("/login");
      router.refresh();
    },
    [router],
  );

  const value = useMemo(
    () => ({ locale, t, me, reloadMe, setLocale, logout }),
    [locale, t, me, reloadMe, setLocale, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
