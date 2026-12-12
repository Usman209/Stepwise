import { EnrollmentView } from "./enrollment-view";

export const metadata = { title: "My learning" };

export default async function Page({ params }: PageProps<"/learn/[enrollmentId]">) {
  const { enrollmentId } = await params;
  return <EnrollmentView enrollmentId={enrollmentId} />;
}
