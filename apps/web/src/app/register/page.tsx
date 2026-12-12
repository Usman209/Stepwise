import { RegisterForm } from "@/components/auth-forms";
import { one, safeNext } from "@/lib/nav";

export const metadata = { title: "Create account" };

export default async function Page({ searchParams }: PageProps<"/register">) {
  const sp = await searchParams;
  return <RegisterForm next={safeNext(sp.next)} invite={one(sp.invite)} />;
}
