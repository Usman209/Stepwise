import { InviteView } from "./invite-view";

export const metadata = { title: "Invitation" };

export default async function Page({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  return <InviteView token={token} />;
}
