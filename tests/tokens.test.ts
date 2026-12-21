import { afterEach, describe, expect, it } from "vitest";
import { accountRejectionReason } from "@/lib/account-rules";
import { completeConnection, disconnectAccount, startConnect, updateAccount } from "@/server/domain/accounts";
import { createPosts } from "@/server/domain/posts";
import { decryptTokenB64 } from "@/server/crypto/tokens";
import { setRepositoryForTests } from "@/server/repository";
import { setupUser } from "./helpers";

afterEach(() => setRepositoryForTests(null));

describe("oauth tokens and duplicate connections", () => {
  it("rejects personal Instagram, non-page Facebook, and YouTube without a channel", () => {
    expect(accountRejectionReason("instagram", profile("personal"))).toMatch(/비즈니스 또는 크리에이터/);
    expect(accountRejectionReason("instagram", profile("creator"))).toBeNull();
    expect(accountRejectionReason("facebook", profile("profile"))).toMatch(/페이지/);
    expect(accountRejectionReason("youtube", { ...profile("channel"), channelId: null })).toMatch(/채널/);
    expect(accountRejectionReason("youtube", { ...profile("channel"), channelId: "UC1" })).toBeNull();
  });

  it("stores ciphertext only and blocks the same account in another workspace", async () => {
    const first = await setupUser("one@example.com", "하나");
    const started = await startConnect(first.repo, first.user.id, first.workspace.id, "threads");
    expect(started.url.startsWith("/oauth/mock/threads?state=")).toBe(true);
    expect(started.url.includes("localhost")).toBe(false);
    const secret = "plain-token-VALUE-should-not-leak";
    await completeConnection(first.repo, {
      state: started.state,
      platform: "threads",
      profile: { ...profile("personal"), platformAccountId: "threads-global-1", username: "one" },
      tokens: { accessToken: secret, refreshToken: "refresh-secret" },
    });
    const stored = first.repo.data.socialTokens[0];
    expect(stored?.accessTokenEnc.includes(secret)).toBe(false);
    expect(stored?.refreshTokenEnc?.includes("refresh-secret")).toBe(false);
    expect(decryptTokenB64(stored!.accessTokenEnc)).toBe(secret);
    expect(JSON.stringify(first.repo.data.socialAccounts)).not.toContain(secret);

    const otherWorkspace = first.repo.data.workspaces[0]!.id;
    const secondUser = await loginSecond(first.repo);
    const secondStart = await startConnect(first.repo, secondUser.userId, secondUser.workspaceId, "threads");
    await expect(completeConnection(first.repo, {
      state: secondStart.state,
      platform: "threads",
      profile: { ...profile("personal"), platformAccountId: "threads-global-1", username: "one" },
      tokens: { accessToken: "another-token" },
    })).rejects.toMatchObject({ code: "DUPLICATE_CONNECTION" });
    expect(otherWorkspace).toBeTruthy();
  });

  it("deletes account data on disconnect and keeps it on reconnect", async () => {
    const user = await setupUser("keep@example.com");
    const started = await startConnect(user.repo, user.user.id, user.workspace.id, "x");
    const connected = await completeConnection(user.repo, {
      state: started.state,
      platform: "x",
      profile: { ...profile("personal"), platformAccountId: "x-keep", username: "keep" },
      tokens: { accessToken: "token-keep" },
    });
    await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [connected.account.id],
      common: { text: "유지될 초안", mediaIds: [] },
      publish: { mode: "draft" },
    });
    await updateAccount(user.repo, user.user.id, connected.account.id, { status: "reconnect_required" });
    const again = await startConnect(user.repo, user.user.id, user.workspace.id, "x");
    const reconnected = await completeConnection(user.repo, {
      state: again.state,
      platform: "x",
      profile: { ...profile("personal"), platformAccountId: "x-keep", username: "keep" },
      tokens: { accessToken: "token-new" },
    });
    expect(reconnected.reconnected).toBe(true);
    expect(user.repo.data.posts).toHaveLength(1);
    expect(user.repo.data.socialAccounts[0]?.status).toBe("connected");

    await expect(disconnectAccount(user.repo, user.user.id, connected.account.id, "nope")).rejects.toMatchObject({ status: 422 });
    const removed = await disconnectAccount(user.repo, user.user.id, connected.account.id, "disconnect");
    expect(removed.removedPosts).toBe(1);
    expect(user.repo.data.posts).toHaveLength(0);
    expect(user.repo.data.socialTokens).toHaveLength(0);
    expect(user.repo.data.socialAccounts).toHaveLength(0);
  });
});

function profile(accountType: string) {
  return {
    platformAccountId: "acct",
    accountType,
    username: "name",
    displayName: "이름",
    channelId: null as string | null,
    samplePostCount: 8,
  };
}

async function loginSecond(repo: Awaited<ReturnType<typeof setupUser>>["repo"]) {
  const { loginOrSignup, createTenant } = await import("@/server/domain/auth");
  const session = await loginOrSignup(repo, { provider: "email", email: "two@example.com", password: "password1", name: "둘" });
  expect(repo.data.organizations).toHaveLength(2);
  await expect(repo.transaction((data) => {
    const user = data.users.find((item) => item.id === session.user.id);
    if (!user) throw new Error("missing");
    return createTenant(data, user);
  })).rejects.toMatchObject({ code: "CONFLICT" });
  return { userId: session.user.id, workspaceId: session.workspace.id };
}
