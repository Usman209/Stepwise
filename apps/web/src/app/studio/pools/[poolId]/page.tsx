import { PoolEditor } from "./pool-editor";

export const metadata = { title: "Question bank" };

export default async function Page({ params }: PageProps<"/studio/pools/[poolId]">) {
  const { poolId } = await params;
  return <PoolEditor poolId={poolId} />;
}
