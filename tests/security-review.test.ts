import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { assertSampleMp4, assertSafeStorageKey, validateMediaBytes } from "@/lib/media-bytes";
import type { Platform } from "@/lib/platforms";
import { sql } from "@/lib/db";
import { completeConnection, startConnect } from "@/server/domain/accounts";
import { completeOnboarding, loginOrSignup } from "@/server/domain/auth";
import { createUpload, writeUpload } from "@/server/domain/media";
import { saveShare } from "@/server/domain/phase2-ops";
import { collectAnalytics, createAutomation, createPipeline, defaultPermissions, inviteMember, runAutomation, updateMember } from "@/server/domain/phase3";
import { decryptTokenB64, encryptTokenB64, getTokenKey, resetDevTokenKeyCache } from "@/server/crypto/tokens";
import { renderReelMp4 } from "@/server/media/render-mp4";
import { putBlob } from "@/server/blobs";
import { loadDocument, saveDocument } from "@/server/repository/db";
import { emptyData } from "@/server/repository/types";
import type { WsRole } from "@/server/repository/types";
import { setupUser } from "./helpers";

afterEach(() => {
  delete process.env.SIGNUP_OPEN;
  delete process.env.ALLOWED_SIGNUP_EMAILS;
  delete process.env.SIGNUP_INVITE_CODE;
  delete process.env.TOKEN_ENCRYPTION_KEY;
  resetEnvCache();
  resetDevTokenKeyCache();
});

function closeSignup() {
  process.env.SIGNUP_OPEN = "0";
  delete process.env.ALLOWED_SIGNUP_EMAILS;
  delete process.env.SIGNUP_INVITE_CODE;
  resetEnvCache();
}

async function connect(
  repo: Awaited<ReturnType<typeof setupUser>>["repo"],
  userId: string,
  workspaceId: string,
  platform: Platform,
  id: string,
) {
  const started = await startConnect(repo, userId, workspaceId, platform);
  const result = await completeConnection(repo, {
    state: started.state,
    platform,
    profile: {
      platformAccountId: id,
      accountType: platform === "instagram" ? "business" : "personal",
      username: id,
      displayName: id,
      channelId: null,
      samplePostCount: 8,
    },
    tokens: { accessToken: `token-${id}` },
  });
  return result.account.id;
}

function box(type: string, payload: Buffer): Buffer {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + payload.length);
  return Buffer.concat([size, Buffer.from(type, "latin1"), payload]);
}

function mp4WithDuration(durationSec: number): Buffer {
  const mvhd = Buffer.alloc(24);
  mvhd.writeUInt32BE(1, 12);
  mvhd.writeUInt32BE(durationSec, 16);
  const ftyp = box("ftyp", Buffer.concat([Buffer.from("isom"), Buffer.alloc(4), Buffer.from("isomiso2mp41")]));
  return Buffer.concat([ftyp, box("moov", box("mvhd", mvhd))]);
}

describe("security review regressions", () => {
  it("rejects uninvited signup and still lets an invited email, allowlist, or invite code register", async () => {
    const owner = await setupUser("gate-owner@example.com", "소유자");
    owner.repo.data.subscriptions[0]!.planCode = "pro";
    const invited = await inviteMember(owner.repo, owner.user.id, {
      workspaceId: owner.workspace.id,
      email: "invited@example.com",
      role: "member",
    });
    const token = invited.url.split("/").pop();
    closeSignup();

    await expect(
      loginOrSignup(owner.repo, { provider: "email", email: "stranger@example.com", password: "password1", name: "낯선" }),
    ).rejects.toMatchObject({ status: 403, code: "SIGNUP_RESTRICTED" });
    const again = await loginOrSignup(owner.repo, {
      provider: "email",
      email: owner.user.email,
      password: "password1",
    });
    expect(again.created).toBe(false);
    expect(again.user.id).toBe(owner.user.id);

    await expect(
      loginOrSignup(owner.repo, {
        provider: "email",
        email: "invited@example.com",
        password: "password1",
        signupCode: "wrong-token",
      }),
    ).rejects.toMatchObject({ status: 403, code: "SIGNUP_RESTRICTED" });
    const joined = await loginOrSignup(owner.repo, {
      provider: "email",
      email: "invited@example.com",
      password: "password1",
      signupCode: token,
    });
    expect(joined.created).toBe(true);
    expect(joined.workspace.id).toBe(owner.workspace.id);
    expect(owner.repo.data.organizations).toHaveLength(1);

    process.env.ALLOWED_SIGNUP_EMAILS = "vip@example.com";
    resetEnvCache();
    const allowed = await loginOrSignup(owner.repo, { provider: "email", email: "vip@example.com", password: "password1" });
    expect(allowed.created).toBe(true);

    delete process.env.ALLOWED_SIGNUP_EMAILS;
    process.env.SIGNUP_INVITE_CODE = "beta-code";
    resetEnvCache();
    await expect(
      loginOrSignup(owner.repo, { provider: "email", email: "nope@example.com", password: "password1", signupCode: "nope" }),
    ).rejects.toMatchObject({ status: 403 });
    const coded = await loginOrSignup(owner.repo, {
      provider: "email",
      email: "coded@example.com",
      password: "password1",
      signupCode: "beta-code",
    });
    expect(coded.created).toBe(true);

    delete process.env.SIGNUP_OPEN;
    resetEnvCache();
    const local = await loginOrSignup(owner.repo, { provider: "email", email: "local-demo@example.com", password: "password1" });
    expect(local.created).toBe(true);
  });

  it("does not store the demo encryption key and reports a clean decrypt failure after restart", async () => {
    delete process.env.TOKEN_ENCRYPTION_KEY;
    resetEnvCache();
    resetDevTokenKeyCache();
    const encoded = getTokenKey().toString("base64");
    const secret = encryptTokenB64("session-secret");
    await sql(
      "insert into app_secret (id, value) values ('token_key', $1) on conflict (id) do update set value = excluded.value",
      [encoded],
    );
    await saveDocument(emptyData());
    expect(await sql("select id from app_secret where id = $1", ["token_key"])).toEqual([]);
    const stored = JSON.stringify(await loadDocument());
    expect(stored).not.toContain(encoded);
    expect(stored).not.toContain("token_key");

    resetDevTokenKeyCache();
    await loadDocument();
    expect(getTokenKey().toString("base64")).not.toBe(encoded);
    expect(() => decryptTokenB64(secret)).toThrow(expect.objectContaining({ status: 409, code: "ACCOUNT_TOKEN_EXPIRED" }));

    process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    resetEnvCache();
    resetDevTokenKeyCache();
    const stable = encryptTokenB64("stable-secret");
    resetDevTokenKeyCache();
    expect(decryptTokenB64(stable)).toBe("stable-secret");
    await saveDocument(emptyData());
    expect(await sql("select id from app_secret where id = $1", ["token_key"])).toEqual([]);
  });

  it("rejects an automation that names a social account outside the workspace", async () => {
    const owner = await setupUser("auto-owner@example.com");
    const other = await loginOrSignup(owner.repo, { provider: "email", email: "auto-other@example.com", password: "password1", name: "다른" });
    await completeOnboarding(owner.repo, other.user.id, { organizationName: "다른 조직", purpose: "create_and_publish" });
    const ownAccount = await connect(owner.repo, owner.user.id, owner.workspace.id, "instagram", "ig-own");
    const foreignAccount = await connect(owner.repo, other.user.id, other.workspace.id, "instagram", "ig-foreign");
    const input = {
      workspaceId: owner.workspace.id,
      triggerType: "comment" as const,
      keywordMode: "any" as const,
      actions: [{ type: "hide" as const }],
    };
    await expect(
      createAutomation(owner.repo, owner.user.id, { ...input, socialAccountId: foreignAccount }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createPipeline(owner.repo, owner.user.id, { workspaceId: owner.workspace.id, name: "남의 계정", socialAccountId: foreignAccount }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      collectAnalytics(owner.repo, owner.user.id, owner.workspace.id, [
        { socialAccountId: foreignAccount, day: "2026-01-08T00:00:00.000Z", engagements: 1 },
      ]),
    ).rejects.toMatchObject({ status: 403 });

    const automation = await createAutomation(owner.repo, owner.user.id, { ...input, socialAccountId: ownAccount });
    owner.repo.data.commentAutomations.find((item) => item.id === automation.id)!.socialAccountId = foreignAccount;
    await expect(
      runAutomation(owner.repo, owner.user.id, automation.id, { platformId: "comment-9", text: "안녕" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(owner.repo.data.automationRuns).toHaveLength(0);
  });

  it("lets only an owner grant the owner role", async () => {
    const owner = await setupUser("role-owner@example.com", "소유자");
    owner.repo.data.subscriptions[0]!.planCode = "pro";
    const admin = await loginOrSignup(owner.repo, { provider: "email", email: "role-admin@example.com", password: "password1", name: "관리" });
    await completeOnboarding(owner.repo, admin.user.id, { organizationName: "관리 조직", purpose: "create_and_publish" });
    const member = await loginOrSignup(owner.repo, { provider: "email", email: "role-member@example.com", password: "password1", name: "멤버" });
    await completeOnboarding(owner.repo, member.user.id, { organizationName: "멤버 조직", purpose: "create_and_publish" });
    await owner.repo.transaction((data) => {
      data.workspaceMembers.push(
        { workspaceId: owner.workspace.id, userId: admin.user.id, role: "admin" satisfies WsRole, permissions: defaultPermissions("admin") },
        { workspaceId: owner.workspace.id, userId: member.user.id, role: "member", permissions: defaultPermissions("member") },
      );
    });

    await expect(
      updateMember(owner.repo, admin.user.id, owner.workspace.id, member.user.id, { role: "owner" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      updateMember(owner.repo, admin.user.id, owner.workspace.id, owner.user.id, { role: "admin" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      inviteMember(owner.repo, admin.user.id, { workspaceId: owner.workspace.id, email: "elevated@example.com", role: "owner" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      updateMember(owner.repo, owner.user.id, owner.workspace.id, owner.user.id, { role: "admin" }),
    ).rejects.toMatchObject({ status: 409 });

    const promoted = await updateMember(owner.repo, owner.user.id, owner.workspace.id, member.user.id, { role: "owner" });
    expect(promoted.role).toBe("owner");
    const invited = await inviteMember(owner.repo, owner.user.id, {
      workspaceId: owner.workspace.id,
      email: "second-owner@example.com",
      role: "owner",
    });
    expect(invited.invite.role).toBe("owner");
    const demoted = await updateMember(owner.repo, owner.user.id, owner.workspace.id, owner.user.id, { role: "admin" });
    expect(demoted.role).toBe("admin");
    await expect(
      updateMember(owner.repo, owner.user.id, owner.workspace.id, admin.user.id, { role: "owner" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("checks sample video bytes and rejects mismatched, oversized, or traversing media", async () => {
    const sample = readFileSync("src/server/media/demo-reel.mp4");
    const inspected = assertSampleMp4(sample);
    expect(inspected.mimeType).toBe("video/mp4");
    expect(inspected.durationSec).toBeGreaterThan(0);
    expect(inspected.durationSec).toBeLessThanOrEqual(5);

    const rendered = await renderReelMp4();
    const checked = validateMediaBytes("video/mp4", rendered.bytes);
    expect(checked.durationSec).toBeGreaterThan(0);
    expect(checked.durationSec).toBeLessThanOrEqual(5);
    expect(["ffmpeg", "demo"]).toContain(rendered.renderer);

    expect(() => validateMediaBytes("video/mp4", mp4WithDuration(31 * 60))).toThrow(/30분/);
    expect(() => validateMediaBytes("image/png", Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toThrow(/선언한 형식/);
    expect(() => assertSafeStorageKey("../etc/passwd")).toThrow(/경로/);
    await expect(putBlob("../secret", Buffer.from("nope"))).rejects.toMatchObject({ status: 422 });

    const user = await setupUser("media-guard@example.com");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01]);
    const created = await createUpload(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      fileName: "../../etc/passwd",
      mimeType: "image/jpeg",
      bytes: jpeg.length,
    });
    expect(created.upload.fileName).toBe("passwd");
    const storedKey = user.repo.data.mediaAssets.find((item) => item.id === created.upload.id)?.storageKey ?? "";
    expect(storedKey.includes("..")).toBe(false);
    expect(() => assertSafeStorageKey(storedKey)).not.toThrow();
    const written = await writeUpload(user.repo, user.user.id, created.upload.id, jpeg);
    expect(written.mimeType).toBe("image/jpeg");
    expect(written.uploadStatus).toBe("uploaded");

    const mismatch = await createUpload(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      fileName: "photo.png",
      mimeType: "image/png",
      bytes: jpeg.length,
    });
    await expect(writeUpload(user.repo, user.user.id, mismatch.upload.id, jpeg)).rejects.toMatchObject({ status: 422 });

    await expect(
      saveShare(user.repo, user.user.id, {
        workspaceId: user.workspace.id,
        fileName: "..\\..\\secret.mp4",
        mimeType: "video/mp4",
        body: Buffer.from("not-a-video"),
      }),
    ).rejects.toMatchObject({ status: 422 });
    const shared = await saveShare(user.repo, user.user.id, {
      workspaceId: user.workspace.id,
      fileName: "clip.mp4",
      mimeType: "video/mp4",
      body: readFileSync("src/server/media/demo-reel.mp4"),
    });
    expect(shared.destination).toBe("media");
    expect(user.repo.data.mediaAssets.find((item) => item.id === shared.id)?.fileName).toBe("clip.mp4");
  });
});
