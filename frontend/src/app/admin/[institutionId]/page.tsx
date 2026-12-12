import { InstitutionAdmin } from "./institution-admin";

export const metadata = { title: "Institution" };

export default async function Page({ params }: PageProps<"/admin/[institutionId]">) {
  const { institutionId } = await params;
  return <InstitutionAdmin institutionId={institutionId} />;
}
