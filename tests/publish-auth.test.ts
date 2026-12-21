import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as tickPublish } from "@/app/api/v1/publish/tick/route";
import { POST as createPostRoute } from "@/app/api/v1/posts/route";
import type { Platform } from "@/lib/platforms";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { completeOnboarding, loginOrSignup } from "@/server/domain/auth";
import { createPosts } from "@/server/domain/posts";
import { createWorkspace } from "@/server/domain/workspaces";
import { publisherTrace, resetPublisherTrace } from "@/server/publish/adapters";
import { drainPublisher } from "@/server/publish/worker";
import { setRepositoryForTests } from "@/server/repository";
import type { Repository } from "@/server/repository";
import { setupUser } from "./helpers";

afterEach(() => {
  setRepositoryForTests(null);
  resetPublisherTrace();
});

async function connect(repo: Repository, userId: string, workspaceId: string, platform: Platform, id: string) {
  const started = await startConnect(repo, userId, workspaceId, platform);
  const result = await completeConnection(repo, {
    state: started.state,
    platform,
    profile: {
      platformAccountId: id,
      accountType: "personal",
      username: id,
      displayName: id,
      samplePostCount: 8,
    },
    tokens: { accessToken: `token-${id}` },
  });
  return result.account.id;
}

async function scheduleDue(repo: Repository, userId: string, workspaceId: string, accountId: string, text = "예약 글") {
  const when = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const created = await createPosts(repo, userId, {
    workspaceId,
    accountIds: [accountId],
    common: { text, mediaIds: [] },
    publish: { mode: "schedule", scheduledAt: when, timezone: "UTC" },
  });
  const postId = created.posts[0]!.id;
  await repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (post) post.scheduledAt = new Date(Date.now() - 60_000).toISOString();
  });
  resetPublisherTrace();
  return postId;
}

async function twoTenants() {
  const owner = await setupUser("owner@example.com", "소유자");
  const other = await loginOrSignup(owner.repo, {
    provider: "email",
    email: "other@example.com",
    password: "password1",
    name: "다른",
  });
  await completeOnboarding(owner.repo, other.user.id, { organizationName: "다른 조직", purpose: "create_and_publish" });
  return { repo: owner.repo, owner, other };
}

function tick(sessionId: string | null, init: {
  workspaceId?: string;
  headerWorkspaceId?: string;
  bodyWorkspaceId?: string;
  cookieWorkspaceId?: string;
  rawBody?: string;
} = {}) {
  const url = new URL("http://localhost:3000/api/v1/publish/tick");
  if (init.workspaceId) url.searchParams.set("workspaceId", init.workspaceId);
  const headers: Record<string, string> = {};
  if (sessionId) {
    const cookies = [`posteady_session=${sessionId}`];
    if (init.cookieWorkspaceId) cookies.push(`posteady_ws=${init.cookieWorkspaceId}`);
    headers.cookie = cookies.join("; ");
  }
  if (init.headerWorkspaceId) headers["x-workspace-id"] = init.headerWorkspaceId;
  let body: string | undefined;
  if (init.rawBody !== undefined) {
    headers["content-type"] = "application/json";
    body = init.rawBody;
  } else if (init.bodyWorkspaceId !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify({ workspaceId: init.bodyWorkspaceId });
  }
  return new NextRequest(url, { method: "POST", headers, body });
}

function expectStillScheduled(repo: Repository, postId: string) {
  const post = repo.data.posts.find((item) => item.id === postId);
  expect(post?.status).toBe("scheduled");
  expect(repo.data.publishJobs.filter((job) => job.postId === postId)).toHaveLength(0);
}

function publishCalls() {
  return publisherTrace().filter((call) => call.op === "publish");
}

describe("publish workspace authorization", () => {
  it("rejects a signed-in user who supplies another workspace id before the worker runs", async () => {
    const { repo, owner, other } = await twoTenants();
    const ownerAccount = await connect(repo, owner.user.id, owner.workspace.id, "threads", "owner-th");
    const otherAccount = await connect(repo, other.user.id, other.workspace.id, "threads", "other-th");
    const ownerPost = await scheduleDue(repo, owner.user.id, owner.workspace.id, ownerAccount, "내 글");
    const otherPost = await scheduleDue(repo, other.user.id, other.workspace.id, otherAccount, "남의 글");

    const viaQuery = await tickPublish(tick(owner.sessionId, { workspaceId: other.workspace.id }));
    expect(viaQuery.status).toBe(403);
    expect((await viaQuery.json()).error.code).toBe("INSUFFICIENT_PERMISSION");

    const viaBody = await tickPublish(tick(owner.sessionId, { bodyWorkspaceId: other.workspace.id }));
    expect(viaBody.status).toBe(403);

    const viaHeader = await tickPublish(tick(owner.sessionId, { headerWorkspaceId: other.workspace.id }));
    expect(viaHeader.status).toBe(403);
    expect(publishCalls()).toHaveLength(0);
    expectStillScheduled(repo, ownerPost);
    expectStillScheduled(repo, otherPost);

    const viaCookie = await tickPublish(tick(owner.sessionId, { cookieWorkspaceId: other.workspace.id }));
    expect(viaCookie.status).toBe(200);
    expect(repo.data.posts.find((post) => post.id === ownerPost)?.status).toBe("published");
    expect(publishCalls()).toHaveLength(1);
    expectStillScheduled(repo, otherPost);

    await expect(
      drainPublisher(repo, { workspaceId: other.workspace.id, actorUserId: owner.user.id }),
    ).rejects.toMatchObject({ status: 403, code: "INSUFFICIENT_PERMISSION" });
    expectStillScheduled(repo, otherPost);
  });

  it("rejects mismatched workspace ids and non-string ids without publishing", async () => {
    const { repo, owner, other } = await twoTenants();
    const account = await connect(repo, other.user.id, other.workspace.id, "x", "other-x");
    const postId = await scheduleDue(repo, other.user.id, other.workspace.id, account);

    const mismatch = await tickPublish(tick(owner.sessionId, {
      workspaceId: owner.workspace.id,
      bodyWorkspaceId: other.workspace.id,
    }));
    expect(mismatch.status).toBe(422);
    expect((await mismatch.json()).error.code).toBe("VALIDATION_ERROR");

    const badType = await tickPublish(tick(owner.sessionId, { rawBody: JSON.stringify({ workspaceId: 12 }) }));
    expect(badType.status).toBe(422);
    expect(publishCalls()).toHaveLength(0);
    expectStillScheduled(repo, postId);
  });

  it("rejects an unauthenticated caller with 401 and does not publish", async () => {
    const { repo, other } = await twoTenants();
    const account = await connect(repo, other.user.id, other.workspace.id, "threads", "other-unauth");
    const postId = await scheduleDue(repo, other.user.id, other.workspace.id, account);

    const response = await tickPublish(tick(null, { workspaceId: other.workspace.id, rawBody: "{" }));
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHENTICATED");
    expect(publishCalls()).toHaveLength(0);
    expectStillScheduled(repo, postId);
  });

  it("lets a member publish their own workspace, including a second workspace they belong to", async () => {
    const owner = await setupUser("member@example.com", "멤버");
    const account = await connect(owner.repo, owner.user.id, owner.workspace.id, "threads", "own-th");
    const ownPost = await scheduleDue(owner.repo, owner.user.id, owner.workspace.id, account, "내 예약");
    const other = await loginOrSignup(owner.repo, {
      provider: "email",
      email: "stranger@example.com",
      password: "password1",
      name: "낯선",
    });
    const strangerAccount = await connect(owner.repo, other.user.id, other.workspace.id, "threads", "stranger-th");
    const strangerPost = await scheduleDue(owner.repo, other.user.id, other.workspace.id, strangerAccount, "다른 예약");

    const calendar = await tickPublish(tick(owner.sessionId));
    expect(calendar.status).toBe(200);
    expect(owner.repo.data.posts.find((post) => post.id === ownPost)?.status).toBe("published");
    expect(publishCalls()).toHaveLength(1);
    expectStillScheduled(owner.repo, strangerPost);

    const second = await createWorkspace(owner.repo, owner.user.id, { name: "둘째", timezone: "Asia/Seoul" });
    const secondAccount = await connect(owner.repo, owner.user.id, second.id, "x", "own-x");
    const secondPost = await scheduleDue(owner.repo, owner.user.id, second.id, secondAccount, "둘째 예약");
    const explicit = await tickPublish(tick(owner.sessionId, { workspaceId: second.id }));
    expect(explicit.status).toBe(200);
    expect(owner.repo.data.posts.find((post) => post.id === secondPost)?.status).toBe("published");
  });

  it("rejects a workspace member who lacks publish permission", async () => {
    const owner = await setupUser("client@example.com", "클라이언트");
    const account = await connect(owner.repo, owner.user.id, owner.workspace.id, "threads", "client-th");
    const postId = await scheduleDue(owner.repo, owner.user.id, owner.workspace.id, account);
    await owner.repo.transaction((data) => {
      const member = data.workspaceMembers.find((item) => item.userId === owner.user.id && item.workspaceId === owner.workspace.id);
      if (!member) return;
      member.role = "client";
    });

    const response = await tickPublish(tick(owner.sessionId, { workspaceId: owner.workspace.id }));
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("INSUFFICIENT_PERMISSION");
    expect(publishCalls()).toHaveLength(0);
    expectStillScheduled(owner.repo, postId);

    await owner.repo.transaction((data) => {
      const member = data.workspaceMembers.find((item) => item.userId === owner.user.id && item.workspaceId === owner.workspace.id);
      if (!member) return;
      member.role = "owner";
      member.permissions["post.schedule"] = false;
    });
    const denied = await tickPublish(tick(owner.sessionId));
    expect(denied.status).toBe(403);
    expect(publishCalls()).toHaveLength(0);
    expectStillScheduled(owner.repo, postId);
  });

  it("rejects publish-now against another workspace and does not create posts or jobs", async () => {
    const { repo, owner, other } = await twoTenants();
    const otherAccount = await connect(repo, other.user.id, other.workspace.id, "threads", "victim-th");
    const beforePosts = repo.data.posts.length;
    const beforeJobs = repo.data.publishJobs.length;

    const response = await createPostRoute(new NextRequest("http://localhost:3000/api/v1/posts", {
      method: "POST",
      headers: {
        cookie: `posteady_session=${owner.sessionId}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        workspaceId: other.workspace.id,
        accountIds: [otherAccount],
        common: { text: "가로채기", mediaIds: [] },
        publish: { mode: "now" },
      }),
    }));
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("INSUFFICIENT_PERMISSION");
    expect(repo.data.posts).toHaveLength(beforePosts);
    expect(repo.data.publishJobs).toHaveLength(beforeJobs);
    expect(publishCalls()).toHaveLength(0);
  });
});
