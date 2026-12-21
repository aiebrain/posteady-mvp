import { accountRejectionReason, type ConnectProfile } from "@/lib/account-rules";
import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import { isPlatform, type Platform } from "@/lib/platforms";
import type { Repository } from "@/server/repository";
import type { AppData, SocialAccountRecord } from "@/server/repository/types";
import { requireMembership, requireWriter } from "@/server/domain/access";
import { assertAccountQuota } from "@/server/domain/phase3";
import { getEnv } from "@/lib/env";
import { encryptTokenB64 } from "@/server/crypto/tokens";
import { getOAuthAdapter } from "@/server/oauth/adapters";
import { createPkcePair } from "@/server/oauth/pkce";

function iso(date = new Date()): string {
  return date.toISOString();
}

export function toPublicAccount(account: SocialAccountRecord) {
  return {
    id: account.id,
    workspaceId: account.workspaceId,
    accountGroupId: account.accountGroupId,
    platform: account.platform,
    platformAccountId: account.platformAccountId,
    accountType: account.accountType,
    username: account.username,
    displayName: account.displayName,
    avatarUrl: account.avatarUrl,
    country: account.country,
    status: account.status,
    dmVisibility: account.dmVisibility,
    igStoryCrosspostDefault: account.igStoryCrosspostDefault,
    samplePostCount: account.samplePostCount,
    createdAt: account.createdAt,
  };
}

export async function startConnect(repo: Repository, userId: string, workspaceId: string, platformRaw: string) {
  if (!isPlatform(platformRaw)) throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 플랫폼입니다.");
  const platform: Platform = platformRaw;
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    const adapter = getOAuthAdapter(platform);
    const pkce = createPkcePair();
    const redirectUri = `${getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/oauth/callback/${platform}`;
    const stateId = uid();
    data.oauthStates.push({
      id: stateId,
      workspaceId,
      userId,
      platform,
      codeVerifier: pkce.verifier,
      redirectUri,
      expiresAt: iso(new Date(Date.now() + 10 * 60 * 1000)),
      createdAt: iso(),
    });
    return {
      url: adapter.buildAuthorizeUrl({
        state: stateId,
        redirectUri,
        codeChallenge: pkce.challenge,
        verifier: pkce.verifier,
      }),
      mode: adapter.mode,
      state: stateId,
    };
  });
}

export async function completeConnection(
  repo: Repository,
  input: {
    state: string;
    platform: Platform;
    profile: ConnectProfile;
    tokens: { accessToken: string; refreshToken?: string; expiresAt?: string | null };
  },
) {
  const reason = accountRejectionReason(input.platform, input.profile);
  if (reason) throw new ApiError(422, "ACCOUNT_TYPE_REJECTED", reason);

  return repo.transaction((data) => {
    const state = data.oauthStates.find((item) => item.id === input.state && item.platform === input.platform);
    if (!state || new Date(state.expiresAt).getTime() < Date.now()) {
      throw new ApiError(400, "OAUTH_STATE_INVALID", "연결 요청이 만료되었습니다. 다시 시도해 주세요.");
    }
    requireWriter(data, state.userId, state.workspaceId);
    data.oauthStates = data.oauthStates.filter((item) => item.id !== state.id);

    const existing = data.socialAccounts.find(
      (account) => account.platform === input.platform && account.platformAccountId === input.profile.platformAccountId,
    );
    if (existing) {
      const sameWorkspace = existing.workspaceId === state.workspaceId;
      if (sameWorkspace && existing.status === "reconnect_required") {
        existing.status = "connected";
        existing.username = input.profile.username;
        existing.displayName = input.profile.displayName;
        existing.accountType = input.profile.accountType;
        existing.avatarUrl = input.profile.avatarUrl ?? existing.avatarUrl;
        existing.updatedAt = iso();
        saveToken(data, existing.id, input.tokens);
        return { account: toPublicAccount(existing), reconnected: true };
      }
      throw new ApiError(
        409,
        "DUPLICATE_CONNECTION",
        sameWorkspace
          ? "이미 이 워크스페이스에 연결된 계정입니다."
          : "이 소셜 계정은 이미 다른 워크스페이스에 연결되어 있습니다. 한 계정은 한 곳에만 연결할 수 있습니다.",
      );
    }

    assertAccountQuota(data, state.workspaceId);
    const account: SocialAccountRecord = {
      id: uid(),
      workspaceId: state.workspaceId,
      accountGroupId: null,
      platform: input.platform,
      platformAccountId: input.profile.platformAccountId.trim(),
      accountType: input.profile.accountType,
      username: input.profile.username.trim(),
      displayName: input.profile.displayName.trim() || input.profile.username.trim(),
      avatarUrl: input.profile.avatarUrl ?? null,
      country: null,
      status: "connected",
      connectedBy: state.userId,
      connectedVia: "app",
      dmVisibility: "workspace",
      igStoryCrosspostDefault: false,
      samplePostCount: input.profile.samplePostCount ?? 12,
      scopes: [],
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.socialAccounts.push(account);
    saveToken(data, account.id, input.tokens);
    return { account: toPublicAccount(account), reconnected: false };
  });
}

function saveToken(
  data: AppData,
  socialAccountId: string,
  tokens: { accessToken: string; refreshToken?: string; expiresAt?: string | null },
) {
  const record = {
    socialAccountId,
    accessTokenEnc: encryptTokenB64(tokens.accessToken),
    refreshTokenEnc: tokens.refreshToken ? encryptTokenB64(tokens.refreshToken) : null,
    keyVersion: 1,
    expiresAt: tokens.expiresAt ?? null,
  };
  const index = data.socialTokens.findIndex((item) => item.socialAccountId === socialAccountId);
  if (index >= 0) data.socialTokens[index] = record;
  else data.socialTokens.push(record);
}

export async function listAccounts(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.socialAccounts.filter((account) => account.workspaceId === workspaceId).map(toPublicAccount);
  });
}

export async function updateAccount(
  repo: Repository,
  userId: string,
  accountId: string,
  patch: {
    accountGroupId?: string | null;
    country?: string | null;
    dmVisibility?: "workspace" | "connector_only" | "hidden";
    igStoryCrosspostDefault?: boolean;
    status?: "reconnect_required";
  },
) {
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireWriter(data, userId, account.workspaceId);
    if (patch.accountGroupId) {
      const group = data.accountGroups.find((item) => item.id === patch.accountGroupId && item.workspaceId === account.workspaceId);
      if (!group) throw new ApiError(422, "VALIDATION_ERROR", "같은 워크스페이스의 계정 그룹만 지정할 수 있습니다.");
    }
    if (patch.accountGroupId !== undefined) account.accountGroupId = patch.accountGroupId;
    if (patch.country !== undefined) account.country = patch.country;
    if (patch.dmVisibility) account.dmVisibility = patch.dmVisibility;
    if (patch.igStoryCrosspostDefault !== undefined) account.igStoryCrosspostDefault = patch.igStoryCrosspostDefault;
    if (patch.status === "reconnect_required") account.status = "reconnect_required";
    account.updatedAt = iso();
    return toPublicAccount(account);
  });
}

export async function disconnectAccount(repo: Repository, userId: string, accountId: string, confirm: string) {
  if (confirm !== "disconnect") {
    throw new ApiError(422, "VALIDATION_ERROR", "연결 해제를 확인하려면 disconnect를 입력해야 합니다.");
  }
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireWriter(data, userId, account.workspaceId);
    const personaIds = new Set(data.personas.filter((persona) => persona.socialAccountId === accountId).map((persona) => persona.id));
    const postIds = new Set(data.posts.filter((post) => post.socialAccountId === accountId).map((post) => post.id));
    data.personas = data.personas.filter((persona) => persona.socialAccountId !== accountId);
    data.posts = data.posts.filter((post) => post.socialAccountId !== accountId);
    data.publishJobs = data.publishJobs.filter((job) => !postIds.has(job.postId));
    data.socialTokens = data.socialTokens.filter((token) => token.socialAccountId !== accountId);
    data.socialAccounts = data.socialAccounts.filter((item) => item.id !== accountId);
    for (const workspace of data.workspaces) {
      if (workspace.defaultAccountId === accountId) workspace.defaultAccountId = null;
    }
    for (const draft of data.drafts) {
      if (draft.personaId && personaIds.has(draft.personaId)) draft.personaId = null;
    }
    return { deleted: true, removedPosts: postIds.size, removedPersonas: personaIds.size };
  });
}

export async function liveCallback(
  repo: Repository,
  platform: Platform,
  input: { code?: string; state?: string; error?: string },
) {
  if (input.error) throw new ApiError(400, "OAUTH_DENIED", "플랫폼 연결이 취소되었습니다.");
  if (!input.code || !input.state) throw new ApiError(400, "OAUTH_STATE_INVALID", "인증 코드가 없습니다.");
  const stateRow = await repo.transaction((data) => data.oauthStates.find((item) => item.id === input.state));
  if (!stateRow) throw new ApiError(400, "OAUTH_STATE_INVALID", "연결 요청을 찾을 수 없습니다.");
  const adapter = getOAuthAdapter(platform);
  if (adapter.mode === "mock") {
    throw new ApiError(400, "OAUTH_NOT_CONFIGURED", "이 플랫폼은 모의 동의 화면으로 연결합니다.");
  }
  const tokens = await adapter.exchangeCode({
    code: input.code,
    redirectUri: stateRow.redirectUri,
    codeVerifier: stateRow.codeVerifier,
  });
  const profile = await adapter.fetchProfile(tokens.accessToken);
  const expiresAt = tokens.expiresIn ? iso(new Date(Date.now() + tokens.expiresIn * 1000)) : null;
  return completeConnection(repo, {
    state: input.state,
    platform,
    profile,
    tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt },
  });
}
