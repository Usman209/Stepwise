import { EvidenceView } from "./evidence-view";

export const metadata = { title: "Process evidence" };

export default async function Page({ params }: PageProps<"/teach/[cohortId]/learners/[enrollmentId]">) {
  const { cohortId, enrollmentId } = await params;
  return <EvidenceView cohortId={cohortId} enrollmentId={enrollmentId} />;
}
