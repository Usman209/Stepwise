import { StepShell } from "./step-shell";

export const metadata = { title: "Step editor" };

export default async function Page({ params }: PageProps<"/studio/tracks/[trackId]/steps/[stepId]">) {
  const { trackId, stepId } = await params;
  return <StepShell trackId={trackId} stepId={stepId} />;
}
