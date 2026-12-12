import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { AppProvider } from "@/components/app-provider";
import { Header } from "@/components/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Stepwise", template: "%s · Stepwise" },
  description: "Project-based learning: try first, limited hints, proof of learning.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f5132",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = (await cookies()).get("sw_locale")?.value === "ur" ? "ur" : "en";
  return (
    <html lang={locale} dir={locale === "ur" ? "rtl" : "ltr"}>
      <body>
        <AppProvider locale={locale}>
          <Header />
          <main className="container">{children}</main>
        </AppProvider>
      </body>
    </html>
  );
}
