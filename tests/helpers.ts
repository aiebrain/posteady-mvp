import { completeOnboarding, loginOrSignup } from "@/server/domain/auth";
import { MemoryRepository } from "@/server/repository/memory";
import { setRepositoryForTests } from "@/server/repository";

export async function setupUser(email = "tester@example.com", name = "테스터") {
  const repo = new MemoryRepository();
  setRepositoryForTests(repo);
  const session = await loginOrSignup(repo, { provider: "email", email, password: "password1", name });
  await completeOnboarding(repo, session.user.id, { organizationName: `${name} 조직`, purpose: "create_and_publish" });
  return { repo, ...session };
}

export function cookieHeader(sessionId: string, workspaceId?: string) {
  return [`posteady_session=${sessionId}`, workspaceId ? `posteady_ws=${workspaceId}` : ""].filter(Boolean).join("; ");
}
