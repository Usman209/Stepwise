import { TrackEditor } from "./track-editor";

export const metadata = { title: "Studio" };

export default async function Page({ params }: PageProps<"/studio/tracks/[trackId]">) {
  const { trackId } = await params;
  return <TrackEditor trackId={trackId} />;
}
