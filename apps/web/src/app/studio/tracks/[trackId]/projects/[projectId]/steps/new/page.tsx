import { NewStep } from "./new-step";

export const metadata = { title: "New step" };

export default async function Page({ params }: PageProps<"/studio/tracks/[trackId]/projects/[projectId]/steps/new">) {
  const { trackId, projectId } = await params;
  return <NewStep trackId={trackId} projectId={projectId} />;
}
