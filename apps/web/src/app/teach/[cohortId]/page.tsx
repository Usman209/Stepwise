import { CohortView } from "./cohort-view";

export const metadata = { title: "Class" };

export default async function Page({ params }: PageProps<"/teach/[cohortId]">) {
  const { cohortId } = await params;
  return <CohortView cohortId={cohortId} />;
}
