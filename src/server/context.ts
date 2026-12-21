import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getRepository } from "@/server/repository";
import { readSession, type SessionContext } from "@/server/domain/auth";

async function loadContext(): Promise<SessionContext | null> {
  const jar = await cookies();
  const sessionId = jar.get("posteady_session")?.value;
  const workspaceId = jar.get("posteady_ws")?.value;
  return getRepository().transaction((data) => readSession(data, sessionId, workspaceId));
}

export async function requireAppContext(): Promise<SessionContext> {
  const ctx = await loadContext();
  if (!ctx) redirect("/login");
  if (!ctx.organization.purpose) redirect("/onboarding");
  return ctx;
}

export async function requireOnboardingContext(): Promise<SessionContext> {
  const ctx = await loadContext();
  if (!ctx) redirect("/login");
  if (ctx.organization.purpose) redirect("/dashboard");
  return ctx;
}
