import { LoginForm } from "@/components/auth-forms";
import { safeNext } from "@/lib/nav";

export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  return <LoginForm next={safeNext(sp.next)} />;
}
