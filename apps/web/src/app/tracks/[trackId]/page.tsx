import { TrackOutline } from "./track-outline";

export default async function Page({ params }: PageProps<"/tracks/[trackId]">) {
  const { trackId } = await params;
  return <TrackOutline trackId={trackId} />;
}
