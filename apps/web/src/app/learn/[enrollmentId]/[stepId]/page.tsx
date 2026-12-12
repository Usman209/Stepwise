import { StepView } from "./step-view";

export const metadata = { title: "Step" };

export default async function Page({ params }: PageProps<"/learn/[enrollmentId]/[stepId]">) {
  const { enrollmentId, stepId } = await params;
  return <StepView key={stepId} enrollmentId={enrollmentId} stepId={stepId} />;
}
