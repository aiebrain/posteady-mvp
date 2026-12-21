import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as mockOauth } from "@/app/api/oauth/mock/[platform]/route";
import { GET as listPostsRoute, POST as createPostRoute } from "@/app/api/v1/posts/route";
import { POST as uploadRoute } from "@/app/api/v1/media/uploads/route";
import { GET as dashboardRoute } from "@/app/api/v1/dashboard/route";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { confirmUpload, createUpload } from "@/server/domain/media";
import { analyzePersona } from "@/server/domain/personas";
import { createPosts, listPosts } from "@/server/domain/posts";
import { createWorkspace, updateWorkspace } from "@/server/domain/workspaces";
import { setRepositoryForTests } from "@/server/repository";
import { MemoryRepository } from "@/server/repository/memory";
import { loginOrSignup } from "@/server/domain/auth";
import { formatInTimeZone } from "@/lib/time";
import { setupUser } from "./helpers";

afterEach(() => setRepositoryForTests(null));

function authed(url: string, sessionId: string, body?: unknown, method = "GET") {
  return new NextRequest(url, {
    method,
    headers: {
      cookie: `posteady_session=${sessionId}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("core API and tenant rules", () => {
  it("signs up one organization and workspace, then rejects a second organization", async () => {
    const repo = new MemoryRepository();
    setRepositoryForTests(repo);
    const response = await login(authed("http://localhost:3000/api/auth/login", "", {
      provider: "email",
      email: "new@example.com",
      password: "password1",
      name: "신규",
    }, "POST"));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.needsOnboarding).toBe(true);
    expect(repo.data.organizations).toHaveLength(1);
    expect(repo.data.workspaces).toHaveLength(1);
    expect(repo.data.organizationMembers).toHaveLength(1);
    const again = await login(authed("http://localhost:3000/api/auth/login", "", {
      provider: "google",
      email: "new@example.com",
      password: "password1",
      name: "신규",
    }, "POST"));
    expect(again.status).toBe(200);
    const takeover = await login(authed("http://localhost:3000/api/auth/login", "", {
      provider: "google",
      email: "new@example.com",
    }, "POST"));
    expect(takeover.status).toBe(401);
    expect(repo.data.organizations).toHaveLength(1);
    expect(repo.data.users[0]?.providers).toEqual(["email", "google"]);
  });

  it("hides another workspace and saves timezone-aware settings", async () => {
    const first = await setupUser("owner@example.com");
    const other = await loginOrSignup(first.repo, { provider: "email", email: "other@example.com", password: "password1", name: "다른" });
    await expect(listPosts(first.repo, first.user.id, { workspaceId: other.workspace.id })).rejects.toMatchObject({ status: 403 });
    const response = await listPostsRoute(authed(`http://localhost:3000/api/v1/posts?workspaceId=${other.workspace.id}`, first.sessionId));
    expect(response.status).toBe(403);
    const created = await createWorkspace(first.repo, first.user.id, { name: "두 번째", timezone: "America/Los_Angeles", language: "ko" });
    const updated = await updateWorkspace(first.repo, first.user.id, created.id, { timezone: "Asia/Tokyo" });
    expect(updated.timezone).toBe("Asia/Tokyo");
    expect(formatInTimeZone("2026-12-21T15:00:00.000Z", updated.timezone)).toContain("22");
  });

  it("rejects an oversized upload and expires an unconfirmed one after 24 hours", async () => {
    const user = await setupUser("media@example.com");
    const response = await uploadRoute(authed("http://localhost:3000/api/v1/media/uploads", user.sessionId, {
      workspaceId: user.workspace.id,
      fileName: "big.jpg",
      mimeType: "image/jpeg",
      bytes: 9 * 1024 * 1024,
    }, "POST"));
    expect(response.status).toBe(422);
    const upload = await createUpload(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      fileName: "ok.png",
      mimeType: "image/png",
      bytes: 1200,
    });
    await user.repo.transaction((data) => {
      const asset = data.mediaAssets.find((item) => item.id === upload.upload.id);
      if (!asset) return;
      asset.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
      asset.uploadStatus = "uploaded";
    });
    await expect(confirmUpload(user.repo, user.user.id, upload.upload.id)).rejects.toThrow(/24시간/);
  });

  it("stores per-channel copy and blocks scheduling when a platform limit is exceeded", async () => {
    const user = await setupUser("compose@example.com");
    const threads = await connect(user, "threads", "th-compose");
    const x = await connect(user, "x", "x-compose");
    const response = await createPostRoute(authed("http://localhost:3000/api/v1/posts", user.sessionId, {
      workspaceId: user.workspace.id,
      accountIds: [threads, x],
      common: { text: "가".repeat(300), mediaIds: [] },
      overrides: { [threads]: { text: "짧은 스레드" } },
      publish: { mode: "schedule", scheduledAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), timezone: "Asia/Seoul" },
    }, "POST"));
    expect(response.status).toBe(422);
    const saved = await createPosts(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      accountIds: [threads, x],
      common: { text: "공통", mediaIds: [] },
      overrides: { [x]: { text: "엑스만 다르게" } },
      publish: { mode: "draft" },
    });
    expect(saved.posts.find((post) => post.socialAccountId === threads)?.body).toBe("공통");
    expect(saved.posts.find((post) => post.socialAccountId === x)?.body).toBe("엑스만 다르게");
  });

  it("marks personas with fewer than five samples and shows an empty dashboard", async () => {
    const user = await setupUser("dash@example.com");
    const empty = await dashboardRoute(authed("http://localhost:3000/api/v1/dashboard", user.sessionId));
    expect(empty.status).toBe(200);
    expect((await empty.json()).empty).toBe(true);
    const accountId = await connect(user, "threads", "samples", 3);
    const persona = await analyzePersona(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      method: "own",
      accountId,
      slot: "A",
    });
    expect(persona.persona.status).toBe("insufficient_sample");
    expect(persona.persona.insufficientSample).toBe(true);
    await expect(analyzePersona(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      method: "own",
      accountId,
      slot: "B",
      name: "두번째",
    })).resolves.toBeTruthy();
    await expect(analyzePersona(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      method: "own",
      accountId,
      slot: "A",
    })).rejects.toMatchObject({ status: 409 });
  });

  it("redirects mock oauth back to the request host so the session cookie still applies", async () => {
    const user = await setupUser("host@example.com");
    const started = await startConnect(user.repo, user.user.id, user.workspace.id, "x");
    const form = new FormData();
    form.set("state", started.state);
    form.set("username", "x_demo");
    form.set("displayName", "X 데모");
    form.set("platformAccountId", "x-host");
    form.set("samplePostCount", "12");
    const response = await mockOauth(
      new NextRequest("http://127.0.0.1:3000/api/oauth/mock/x", {
        method: "POST",
        headers: { host: "127.0.0.1:3000" },
        body: form,
      }),
      { params: Promise.resolve({ platform: "x" }) },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://127.0.0.1:3000/accounts?connected=1");
  });
});

async function connect(user: Awaited<ReturnType<typeof setupUser>>, platform: "threads" | "x", id: string, samples = 12) {
  const started = await startConnect(user.repo, user.user.id, user.workspace.id, platform);
  const result = await completeConnection(user.repo, {
    state: started.state,
    platform,
    profile: {
      platformAccountId: id,
      accountType: "personal",
      username: id,
      displayName: id,
      samplePostCount: samples,
    },
    tokens: { accessToken: `tok-${id}` },
  });
  return result.account.id;
}
