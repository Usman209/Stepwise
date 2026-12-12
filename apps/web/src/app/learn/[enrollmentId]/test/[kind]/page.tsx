import { notFound } from "next/navigation";
import { TestView } from "./test-view";

export const metadata = { title: "Test" };

export default async function Page({ params }: PageProps<"/learn/[enrollmentId]/test/[kind]">) {
  const { enrollmentId, kind } = await params;
  if (kind !== "pre" && kind !== "post") notFound();
  return <TestView enrollmentId={enrollmentId} kind={kind} />;
}
