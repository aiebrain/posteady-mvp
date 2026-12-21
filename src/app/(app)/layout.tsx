import { AppShell } from "@/components/app-shell";
import { requireAppContext } from "@/server/context";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAppContext();
  return <AppShell ctx={ctx}>{children}</AppShell>;
}
