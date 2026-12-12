import { GoogleCallback } from "@/components/auth-forms";
import { one } from "@/lib/nav";

export default async function Page({ searchParams }: PageProps<"/auth/callback">) {
  const sp = await searchParams;
  return <GoogleCallback code={one(sp.code)} next="/tracks" />;
}
