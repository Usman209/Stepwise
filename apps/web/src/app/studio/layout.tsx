import { StudioGuard } from "@/components/studio";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <StudioGuard>{children}</StudioGuard>;
}
