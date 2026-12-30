import { ApiError } from "@/lib/errors";
import { uid, randomToken } from "@/lib/ids";
import { simplePdf } from "@/lib/phase2/rules";
import {
  assertFeature,
  assertWithinLimit,
  applyAddons,
  baseLimits,
  featureEnabled,
  isPlanCode,
  minCollectIntervalHours,
  PLAN_PRICES_KRW,
  type Feature,
  type PlanCode,
  type QuotaKey,
} from "@/lib/phase3/plans";
import {
  AI_LINK_MS,
  API_KEY_LIMIT_PER_MINUTE,
  API_USER_LIMIT_PER_MINUTE,
  CLIENT_LINK_MS,
  COMPETITOR_REFRESH_MS,
  SAVED_REPLY_LIMIT,
  applyLocalization,
  approvalAfterEdit,
  assertSlug,
  canSeeDirectMessages,
  compareTotals,
  failureRate,
  hitFixedWindow,
  inHalfOpen,
  isRankHour,
  keywordMatches,
  messagingWindowOpen,
  monthKey,
  payloadHash,
  previousWindow,
  queueLagMs,
  reactionScore,
  resolveIdempotency,
  sha256,
  stageOutcome,
  toCsv,
  verifyWebhookSignature,
  type PipelineStage,
  type StageMode,
} from "@/lib/phase3/rules";
import { zonedParts } from "@/lib/time";
import type { Repository } from "@/server/repository";
import type {
  AppData,
  ApprovalRequestRecord,
  PostRecord,
  StageMode as StoredStageMode,
  SubscriptionRecord,
  WsRole,
} from "@/server/repository/types";
import { requireMembership, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { applyCharge } from "@/server/domain/credits";

function iso(date = new Date()): string {
  return date.toISOString();
}

function configuredSecret(name: "BILLING_WEBHOOK_SECRET" | "SNS_WEBHOOK_SECRET"): string | null {
  const value = process.env[name]?.trim() ?? "";
  return value.length > 0 ? value : null;
}

export function planSnapshot(data: AppData, organizationId: string, now = new Date()) {
  const subscription = data.subscriptions.find((item) => item.organizationId === organizationId) ?? null;
  const trialing = Boolean(
    subscription && subscription.status === "trialing" && subscription.trialEndsAt && new Date(subscription.trialEndsAt).getTime() > now.getTime(),
  );
  const paid = Boolean(
    subscription &&
      (subscription.status === "active" ||
        (subscription.status === "canceled" && subscription.currentPeriodEnd && new Date(subscription.currentPeriodEnd).getTime() > now.getTime())),
  );
  let plan: PlanCode | null = null;
  if (subscription && isPlanCode(subscription.planCode) && (trialing || paid)) plan = subscription.planCode;
  const limits = applyAddons(baseLimits(plan, subscription?.accountQuantity ?? 1), subscription?.addons, paid);
  if (!plan) {
    limits.accounts = 0;
    limits.users = 0;
    limits.workspaces = 0;
    limits.ideaSources = 0;
    limits.pipelines = 0;
    limits.storageBytes = 0;
    limits.naverKeywords = 0;
    limits.apiCalls = 0;
    limits.linkPages = 0;
  }
  return { subscription, plan, trialing, paid, limits };
}

function orgIdOf(data: AppData, workspaceId: string): string {
  return workspaceOrThrow(data, workspaceId).organizationId;
}

function guardFeature(data: AppData, workspaceId: string, feature: Feature, now = new Date()) {
  const snapshot = planSnapshot(data, orgIdOf(data, workspaceId), now);
  assertFeature(snapshot.plan, feature, { trialing: snapshot.trialing });
  return snapshot;
}

function countQuota(data: AppData, organizationId: string, key: QuotaKey): number {
  const workspaces = data.workspaces.filter((item) => item.organizationId === organizationId && !item.deletedAt);
  const ids = new Set(workspaces.map((item) => item.id));
  if (key === "workspaces") return workspaces.length;
  if (key === "accounts") return data.socialAccounts.filter((item) => ids.has(item.workspaceId) && item.status !== "disconnected").length;
  if (key === "users") {
    const users = new Set<string>();
    for (const member of data.workspaceMembers) if (ids.has(member.workspaceId)) users.add(member.userId);
    for (const member of data.organizationMembers) if (member.organizationId === organizationId) users.add(member.userId);
    return users.size;
  }
  if (key === "pipelines") return data.pipelines.filter((item) => item.organizationId === organizationId).length;
  if (key === "naverKeywords") return data.rankTargets.filter((item) => ids.has(item.workspaceId)).length;
  if (key === "linkPages") return data.linkPages.filter((item) => ids.has(item.workspaceId)).length;
  if (key === "storageBytes") {
    return data.mediaAssets.filter((item) => ids.has(item.workspaceId)).reduce((sum, item) => sum + item.bytes, 0);
  }
  if (key === "ideaSources") return data.ideaSources.filter((item) => ids.has(item.workspaceId)).length;
  const month = monthKey();
  return data.apiUsage.find((item) => item.organizationId === organizationId && item.month === month)?.calls ?? 0;
}

export function assertQuota(data: AppData, organizationId: string, key: QuotaKey, delta = 1, now = new Date()) {
  const snapshot = planSnapshot(data, organizationId, now);
  assertWithinLimit(key, countQuota(data, organizationId, key), delta, snapshot.limits[key]);
  return snapshot;
}

export function assertWorkspaceQuota(data: AppData, organizationId: string) {
  assertQuota(data, organizationId, "workspaces", 1);
}

export function assertAccountQuota(data: AppData, workspaceId: string) {
  assertQuota(data, orgIdOf(data, workspaceId), "accounts", 1);
}

export function assertStorageQuota(data: AppData, workspaceId: string, bytes: number) {
  assertQuota(data, orgIdOf(data, workspaceId), "storageBytes", bytes);
}

function denyClient(role: WsRole, area: "billing" | "members") {
  if (role !== "client") return;
  throw new ApiError(
    403,
    "INSUFFICIENT_PERMISSION",
    area === "billing" ? "클라이언트는 결제 정보에 접근할 수 없습니다." : "클라이언트는 멤버 목록을 볼 수 없습니다.",
  );
}

export function defaultPermissions(role: WsRole): Record<string, boolean> {
  if (role === "client") {
    return {
      "account.connect": true,
      "post.view": true,
      "comment.view": true,
      "analytics.view": true,
      "analytics.download": true,
      "post.schedule": false,
      "post.write": false,
      "comment.write": false,
      "dm.view": false,
      "dm.send": false,
      "persona.edit": false,
      "studio.use": false,
      "ai.use": false,
      "pipeline.approve": false,
    };
  }
  return {
    "post.schedule": true,
    "post.write": true,
    "account.connect": true,
    "ai.use": true,
    "persona.edit": true,
    "analytics.view": true,
    "comment.view": true,
    "dm.view": true,
    "pipeline.approve": role === "owner" || role === "admin",
  };
}

function requireManager(data: AppData, userId: string, workspaceId: string) {
  const member = requireMembership(data, userId, workspaceId);
  if (member.role !== "owner" && member.role !== "admin") {
    throw new ApiError(403, "INSUFFICIENT_PERMISSION", "관리자 이상만 이 작업을 할 수 있습니다.");
  }
  return member;
}

const WORKSPACE_ROLES: readonly WsRole[] = ["owner", "admin", "member", "client"];

function assertWorkspaceRole(role: string): asserts role is WsRole {
  if (!WORKSPACE_ROLES.includes(role as WsRole)) {
    throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 역할입니다.");
  }
}

function requireWorkspaceAccount(data: AppData, workspaceId: string, socialAccountId: string) {
  const account = data.socialAccounts.find((item) => item.id === socialAccountId && item.workspaceId === workspaceId);
  if (!account) {
    throw new ApiError(403, "INSUFFICIENT_PERMISSION", "다른 워크스페이스의 소셜 계정은 사용할 수 없습니다.");
  }
  return account;
}

export async function getBilling(repo: Repository, userId: string, workspaceId: string, now = new Date()) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    denyClient(member.role, "billing");
    const organizationId = orgIdOf(data, workspaceId);
    const snapshot = planSnapshot(data, organizationId, now);
    return {
      subscription: snapshot.subscription,
      plan: snapshot.plan,
      trialing: snapshot.trialing,
      paid: snapshot.paid,
      limits: snapshot.limits,
      usage: {
        accounts: countQuota(data, organizationId, "accounts"),
        users: countQuota(data, organizationId, "users"),
        workspaces: countQuota(data, organizationId, "workspaces"),
        pipelines: countQuota(data, organizationId, "pipelines"),
        naverKeywords: countQuota(data, organizationId, "naverKeywords"),
        linkPages: countQuota(data, organizationId, "linkPages"),
        apiCalls: countQuota(data, organizationId, "apiCalls"),
      },
      prices: PLAN_PRICES_KRW,
    };
  });
}

export function paymentAdapter(provider: "domestic" | "international") {
  const configured = provider === "international" ? Boolean(process.env.STRIPE_SECRET_KEY) : Boolean(process.env.DOMESTIC_PG_KEY);
  return {
    provider,
    mode: configured ? "sandbox" : "mock",
    liveNetwork: false,
  } as const;
}

export async function startCheckout(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; planCode: string; provider?: "domestic" | "international"; billingCycle?: "monthly" | "annual" },
) {
  if (!isPlanCode(input.planCode) || input.planCode === "naver_rank") {
    throw new ApiError(422, "VALIDATION_ERROR", "구독할 수 있는 플랜이 아닙니다.");
  }
  const provider = input.provider ?? "domestic";
  const adapter = paymentAdapter(provider);
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, input.workspaceId);
    denyClient(member.role, "billing");
    const organizationId = orgIdOf(data, input.workspaceId);
    const sessionId = `sandbox_${uid()}`;
    const subscription = data.subscriptions.find((item) => item.organizationId === organizationId);
    if (subscription) {
      subscription.paymentProvider = adapter.mode === "mock" ? "mock" : provider;
      subscription.providerSubscriptionId = sessionId;
      subscription.billingCycle = input.billingCycle ?? "monthly";
      subscription.updatedAt = iso();
    }
    return {
      provider: adapter.provider,
      mode: adapter.mode,
      sessionId,
      url: `/billing/sandbox?session=${sessionId}&plan=${input.planCode}`,
    };
  });
}

function touchSubscription(data: AppData, organizationId: string): SubscriptionRecord {
  const subscription = data.subscriptions.find((item) => item.organizationId === organizationId);
  if (!subscription) throw new ApiError(404, "NOT_FOUND", "구독을 찾을 수 없습니다.");
  return subscription;
}

export async function cancelSubscription(repo: Repository, userId: string, workspaceId: string, now = new Date()) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    denyClient(member.role, "billing");
    const subscription = touchSubscription(data, orgIdOf(data, workspaceId));
    subscription.status = "canceled";
    subscription.canceledAt = iso(now);
    if (!subscription.currentPeriodEnd) subscription.currentPeriodEnd = subscription.trialEndsAt;
    subscription.updatedAt = iso(now);
    return subscription;
  });
}

export async function scheduleDowngrade(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; planCode: string; addons?: Record<string, number> },
  now = new Date(),
) {
  if (!isPlanCode(input.planCode)) throw new ApiError(422, "VALIDATION_ERROR", "알 수 없는 플랜입니다.");
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, input.workspaceId);
    denyClient(member.role, "billing");
    const subscription = touchSubscription(data, orgIdOf(data, input.workspaceId));
    subscription.pendingDowngrade = {
      planCode: input.planCode,
      addons: input.addons,
      accountQuantity: subscription.accountQuantity,
    };
    subscription.updatedAt = iso(now);
    return { pendingDowngrade: subscription.pendingDowngrade, appliesAt: subscription.currentPeriodEnd ?? subscription.trialEndsAt };
  });
}

export function applyRenewal(data: AppData, organizationId: string, now = new Date()) {
  const subscription = touchSubscription(data, organizationId);
  const boundary = subscription.currentPeriodEnd ?? subscription.trialEndsAt;
  if (!boundary || new Date(boundary).getTime() > now.getTime()) return subscription;
  if (subscription.pendingDowngrade) {
    subscription.planCode = subscription.pendingDowngrade.planCode;
    if (subscription.pendingDowngrade.addons) subscription.addons = subscription.pendingDowngrade.addons;
    subscription.pendingDowngrade = null;
  }
  if (subscription.status === "canceled" || subscription.status === "trialing") subscription.status = "expired";
  else {
    const cycle = subscription.billingCycle === "annual" ? 365 : 30;
    subscription.currentPeriodEnd = new Date(now.getTime() + cycle * 24 * 60 * 60 * 1000).toISOString();
  }
  subscription.updatedAt = iso(now);
  return subscription;
}

export async function handleBillingWebhook(repo: Repository, rawBody: string, signature: string | null, now = new Date()) {
  const billingKey = configuredSecret("BILLING_WEBHOOK_SECRET");
  if (!billingKey || !verifyWebhookSignature(billingKey, rawBody, signature)) {
    throw new ApiError(401, "INVALID_SIGNATURE", "결제 웹훅 서명이 올바르지 않습니다.");
  }
  const event = JSON.parse(rawBody) as {
    id?: string;
    type?: string;
    provider?: string;
    organizationId?: string;
    planCode?: string;
    billingCycle?: "monthly" | "annual";
  };
  if (!event.id || !event.type) throw new ApiError(422, "VALIDATION_ERROR", "웹훅 이벤트가 올바르지 않습니다.");
  const provider = event.provider ?? "mock";
  return repo.transaction((data) => {
    if (data.billingEvents.some((item) => item.provider === provider && item.eventId === event.id)) {
      return { duplicate: true, applied: false };
    }
    const subscription = event.organizationId ? data.subscriptions.find((item) => item.organizationId === event.organizationId) : undefined;
    if (event.type === "checkout.completed" && subscription && event.planCode && isPlanCode(event.planCode)) {
      const cycle = event.billingCycle === "annual" ? 365 : 30;
      subscription.planCode = event.planCode;
      subscription.status = "active";
      subscription.billingCycle = event.billingCycle ?? subscription.billingCycle ?? "monthly";
      subscription.currentPeriodEnd = new Date(now.getTime() + cycle * 24 * 60 * 60 * 1000).toISOString();
      subscription.pendingDowngrade = null;
      subscription.canceledAt = null;
      subscription.updatedAt = iso(now);
    }
    if (event.type === "subscription.canceled" && subscription) {
      subscription.status = "canceled";
      subscription.canceledAt = subscription.canceledAt ?? iso(now);
      subscription.updatedAt = iso(now);
    }
    data.billingEvents.push({
      id: uid(),
      organizationId: event.organizationId ?? null,
      provider,
      eventId: event.id!,
      type: event.type!,
      payloadHash: payloadHash(event),
      status: "processed",
      createdAt: iso(now),
    });
    return { duplicate: false, applied: true };
  });
}

export async function handleSnsWebhook(repo: Repository, rawBody: string, signature: string | null, now = new Date()) {
  const snsKey = configuredSecret("SNS_WEBHOOK_SECRET");
  if (!snsKey || !verifyWebhookSignature(snsKey, rawBody, signature)) {
    throw new ApiError(401, "INVALID_SIGNATURE", "SNS 웹훅 서명이 올바르지 않습니다.");
  }
  const event = JSON.parse(rawBody) as { id?: string; provider?: string };
  if (!event.id) throw new ApiError(422, "VALIDATION_ERROR", "이벤트 ID가 필요합니다.");
  const provider = event.provider ?? "meta";
  return repo.transaction((data) => {
    if (data.snsWebhookEvents.some((item) => item.provider === provider && item.eventId === event.id)) {
      return { duplicate: true };
    }
    data.snsWebhookEvents.push({ id: uid(), provider, eventId: event.id!, createdAt: iso(now) });
    return { duplicate: false };
  });
}

export async function listMembers(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    denyClient(member.role, "members");
    const members = data.workspaceMembers
      .filter((item) => item.workspaceId === workspaceId)
      .map((item) => ({
        ...item,
        email: data.users.find((user) => user.id === item.userId)?.email ?? null,
        name: data.users.find((user) => user.id === item.userId)?.name ?? null,
      }));
    const invites = data.workspaceInvites.filter((item) => item.workspaceId === workspaceId && !item.acceptedAt && !item.revokedAt);
    return { members, invites: invites.map((invite) => ({ ...invite, tokenHash: undefined })) };
  });
}

export async function inviteMember(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; email: string; role: WsRole; permissions?: Record<string, boolean>; emailLanguage?: string },
  now = new Date(),
) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, "VALIDATION_ERROR", "이메일 형식이 올바르지 않습니다.");
  assertWorkspaceRole(input.role);
  return repo.transaction((data) => {
    const actor = requireManager(data, userId, input.workspaceId);
    if (input.role === "owner" && actor.role !== "owner") {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "소유자 역할은 워크스페이스 소유자만 초대할 수 있습니다.");
    }
    const snapshot = guardFeature(data, input.workspaceId, "roles", now);
    assertWithinLimit("users", countQuota(data, snapshot.subscription?.organizationId ?? orgIdOf(data, input.workspaceId), "users"), 1, snapshot.limits.users);
    const existingUser = data.users.find((user) => user.email === email);
    const organizationId = orgIdOf(data, input.workspaceId);
    if (existingUser) {
      const membership = data.organizationMembers.find((item) => item.userId === existingUser.id);
      if (membership && membership.organizationId !== organizationId) {
        throw new ApiError(409, "CONFLICT", "다른 조직에 속한 사용자는 초대할 수 없습니다.");
      }
    }
    const token = randomToken(24);
    const invite = {
      id: uid(),
      workspaceId: input.workspaceId,
      email,
      role: input.role,
      permissions: { ...defaultPermissions(input.role), ...(input.permissions ?? {}) },
      emailLanguage: input.emailLanguage ?? "ko",
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      acceptedAt: null,
      revokedAt: null,
      createdBy: userId,
      createdAt: iso(now),
    };
    data.workspaceInvites.push(invite);
    return { invite: { ...invite, tokenHash: undefined }, url: `/invitation/${token}` };
  });
}

export async function updateMember(
  repo: Repository,
  userId: string,
  workspaceId: string,
  targetUserId: string,
  input: { role?: WsRole; permissions?: Record<string, boolean> },
) {
  if (input.role) assertWorkspaceRole(input.role);
  return repo.transaction((data) => {
    const actor = requireManager(data, userId, workspaceId);
    guardFeature(data, workspaceId, "roles");
    const target = data.workspaceMembers.find((item) => item.workspaceId === workspaceId && item.userId === targetUserId);
    if (!target) throw new ApiError(404, "NOT_FOUND", "멤버를 찾을 수 없습니다.");
    if (actor.role !== "owner" && (target.role === "owner" || input.role === "owner")) {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "소유자 역할은 워크스페이스 소유자만 부여하거나 바꿀 수 있습니다.");
    }
    if (input.role) {
      target.role = input.role;
      target.permissions = { ...defaultPermissions(input.role), ...target.permissions, ...(input.permissions ?? {}) };
    } else if (input.permissions) {
      target.permissions = { ...target.permissions, ...input.permissions };
    }
    if (target.role === "client") {
      target.permissions["billing.view"] = false;
      target.permissions["members.view"] = false;
    }
    const owners = data.workspaceMembers.filter((item) => item.workspaceId === workspaceId && item.role === "owner");
    if (owners.length === 0) {
      throw new ApiError(409, "CONFLICT", "워크스페이스에는 소유자가 한 명 이상 있어야 합니다.");
    }
    return target;
  });
}

export async function acceptInvite(repo: Repository, userId: string, token: string, now = new Date()) {
  const tokenHash = sha256(token);
  return repo.transaction((data) => {
    const invite = data.workspaceInvites.find((item) => item.tokenHash === tokenHash);
    if (!invite || invite.revokedAt || new Date(invite.expiresAt).getTime() <= now.getTime()) {
      throw new ApiError(410, "LINK_EXPIRED", "초대 링크를 사용할 수 없습니다.");
    }
    const user = data.users.find((item) => item.id === userId);
    if (!user || user.email !== invite.email) throw new ApiError(403, "INSUFFICIENT_PERMISSION", "초대받은 이메일로 로그인해야 합니다.");
    const organizationId = orgIdOf(data, invite.workspaceId);
    const orgMember = data.organizationMembers.find((item) => item.userId === userId);
    if (orgMember && orgMember.organizationId !== organizationId) {
      throw new ApiError(409, "CONFLICT", "다른 조직에 속한 사용자는 참여할 수 없습니다.");
    }
    if (!orgMember) data.organizationMembers.push({ organizationId, userId, orgRole: "member" });
    if (!data.workspaceMembers.some((item) => item.workspaceId === invite.workspaceId && item.userId === userId)) {
      data.workspaceMembers.push({
        workspaceId: invite.workspaceId,
        userId,
        role: invite.role,
        permissions: invite.permissions,
      });
    }
    invite.acceptedAt = iso(now);
    return { workspaceId: invite.workspaceId, role: invite.role };
  });
}

export async function createConnectLink(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; kind?: "client" | "ai"; platforms?: string[]; dmVisibility?: "workspace" | "connector_only" | "hidden" },
  now = new Date(),
) {
  const kind = input.kind ?? "client";
  return repo.transaction((data) => {
    requireManager(data, userId, input.workspaceId);
    const snapshot = planSnapshot(data, orgIdOf(data, input.workspaceId), now);
    if (kind === "client") assertFeature(snapshot.plan, "client_links", { trialing: snapshot.trialing });
    else assertFeature(snapshot.plan, "api", { trialing: snapshot.trialing });
    const token = randomToken(24);
    const record = {
      id: uid(),
      workspaceId: input.workspaceId,
      kind,
      platforms: input.platforms ?? ["instagram", "threads", "x", "linkedin", "tiktok", "youtube", "facebook"],
      dmVisibility: input.dmVisibility ?? "workspace",
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + (kind === "ai" ? AI_LINK_MS : CLIENT_LINK_MS)).toISOString(),
      revokedAt: null,
      createdBy: userId,
      createdAt: iso(now),
    };
    data.connectLinks.push(record);
    return {
      id: record.id,
      kind: record.kind,
      expiresAt: record.expiresAt,
      dmVisibility: record.dmVisibility,
      url: `/connect/${token}`,
    };
  });
}

export async function listConnectLinks(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireManager(data, userId, workspaceId);
    return data.connectLinks
      .filter((item) => item.workspaceId === workspaceId)
      .map(({ tokenHash: _token, ...item }) => item);
  });
}

export async function revokeConnectLink(repo: Repository, userId: string, linkId: string, now = new Date()) {
  return repo.transaction((data) => {
    const link = data.connectLinks.find((item) => item.id === linkId);
    if (!link) throw new ApiError(404, "NOT_FOUND", "연결 링크를 찾을 수 없습니다.");
    requireManager(data, userId, link.workspaceId);
    link.revokedAt = iso(now);
    return { id: link.id, revokedAt: link.revokedAt };
  });
}

export async function redeemConnectLink(repo: Repository, token: string, now = new Date()) {
  const tokenHash = sha256(token);
  return repo.transaction((data) => {
    const link = data.connectLinks.find((item) => item.tokenHash === tokenHash);
    if (!link || link.revokedAt || new Date(link.expiresAt).getTime() <= now.getTime()) {
      throw new ApiError(410, "LINK_EXPIRED", "만료되었거나 취소된 연결 링크입니다.");
    }
    return {
      id: link.id,
      workspaceId: link.workspaceId,
      kind: link.kind,
      platforms: link.platforms,
      dmVisibility: link.dmVisibility,
      expiresAt: link.expiresAt,
    };
  });
}

export async function putApprovalPolicy(
  repo: Repository,
  userId: string,
  workspaceId: string,
  input: { flow: "off" | "approve_only" | "review_then_approve"; reviewers?: string[]; approvers?: string[]; targets?: ("post" | "carousel" | "video")[] },
) {
  return repo.transaction((data) => {
    requireManager(data, userId, workspaceId);
    guardFeature(data, workspaceId, "approvals");
    const policy = {
      workspaceId,
      flow: input.flow,
      reviewers: input.reviewers ?? [],
      approvers: input.approvers ?? [],
      targets: input.targets ?? ["post", "carousel", "video"],
    };
    const index = data.approvalPolicies.findIndex((item) => item.workspaceId === workspaceId);
    if (index >= 0) data.approvalPolicies[index] = policy;
    else data.approvalPolicies.push(policy);
    return policy;
  });
}

export function ensureApprovalRequest(data: AppData, post: PostRecord, userId: string | null, now = new Date()) {
  const policy = data.approvalPolicies.find((item) => item.workspaceId === post.workspaceId);
  if (!policy || policy.flow === "off" || !policy.targets.includes("post")) return null;
  const existing = data.approvalRequests.find((item) => item.targetType === "post" && item.targetId === post.id);
  if (existing) return existing;
  const request: ApprovalRequestRecord = {
    id: uid(),
    workspaceId: post.workspaceId,
    targetType: "post",
    targetId: post.id,
    language: null,
    state: policy.flow === "review_then_approve" ? "pending_review" : "pending_approval",
    submittedVersion: post.version,
    contentHash: sha256(post.body),
    dueAt: post.scheduledAt,
    requestedBy: userId,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  data.approvalRequests.push(request);
  return request;
}

export function approvalBlocksPublish(data: AppData, post: PostRecord): string | null {
  const policy = data.approvalPolicies.find((item) => item.workspaceId === post.workspaceId);
  if (!policy || policy.flow === "off" || !policy.targets.includes("post")) return null;
  const request = data.approvalRequests.find((item) => item.targetType === "post" && item.targetId === post.id);
  if (!request || request.state !== "approved") return "승인되지 않은 게시물은 발행할 수 없습니다.";
  return null;
}

export function assertDownloadAllowed(data: AppData, workspaceId: string, targetType: "carousel" | "video" | "post", targetId: string) {
  const policy = data.approvalPolicies.find((item) => item.workspaceId === workspaceId);
  if (!policy || policy.flow === "off" || !policy.targets.includes(targetType === "post" ? "post" : targetType)) return;
  const request = data.approvalRequests.find((item) => item.targetType === targetType && item.targetId === targetId);
  if (!request || request.state !== "approved") {
    throw new ApiError(403, "APPROVAL_REQUIRED", "승인 전에는 다운로드할 수 없습니다.");
  }
}

export function noteScheduleOnlyChange(data: AppData, post: PostRecord) {
  const request = data.approvalRequests.find((item) => item.targetType === "post" && item.targetId === post.id);
  if (!request) return request;
  request.dueAt = post.scheduledAt;
  request.updatedAt = iso();
  return request;
}

export async function updateTrackedPostContent(repo: Repository, userId: string, postId: string, body: string) {
  if (!body.trim()) throw new ApiError(422, "VALIDATION_ERROR", "본문이 필요합니다.");
  return repo.transaction((data) => {
    const post = data.posts.find((item) => item.id === postId);
    if (!post) throw new ApiError(404, "NOT_FOUND", "게시물을 찾을 수 없습니다.");
    requireWriter(data, userId, post.workspaceId);
    const changed = post.body !== body;
    post.body = body;
    if (changed) post.version += 1;
    post.updatedAt = iso();
    const request = data.approvalRequests.find((item) => item.targetType === "post" && item.targetId === post.id);
    if (request && changed) {
      const next = approvalAfterEdit(request.state, true);
      if (next !== request.state) {
        request.state = "pending_approval";
        request.submittedVersion += 1;
        request.contentHash = sha256(body);
        request.updatedAt = iso();
      }
    }
    return { post, approval: request ?? null };
  });
}

export async function listApprovals(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.approvalRequests.filter((item) => item.workspaceId === workspaceId);
  });
}

export async function decideApproval(
  repo: Repository,
  userId: string,
  requestId: string,
  input: { decision: "review_done" | "approve" | "hold" | "request_changes"; reason?: string },
  now = new Date(),
) {
  return repo.transaction((data) => {
    const request = data.approvalRequests.find((item) => item.id === requestId);
    if (!request) throw new ApiError(404, "NOT_FOUND", "승인 요청을 찾을 수 없습니다.");
    const member = requireMembership(data, userId, request.workspaceId);
    const allowed = member.role === "owner" || member.role === "admin" || member.permissions["pipeline.approve"] === true || member.role === "member";
    if (member.role === "client" && member.permissions["pipeline.approve"] !== true) {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "승인 권한이 없습니다.");
    }
    if (!allowed) throw new ApiError(403, "INSUFFICIENT_PERMISSION", "승인 권한이 없습니다.");
    if (request.state === "approved" && input.decision === "approve") {
      throw new ApiError(409, "APPROVAL_CONFLICT", "이미 처리된 승인 요청입니다.");
    }
    const decision = {
      id: uid(),
      requestId,
      actorId: userId,
      viaClientLink: false,
      decision: input.decision,
      reason: input.reason ?? null,
      snapshot: { state: request.state, version: request.submittedVersion },
      createdAt: iso(now),
    };
    data.approvalDecisions.push(decision);
    if (input.decision === "approve") request.state = "approved";
    else if (input.decision === "request_changes") request.state = "changes_requested";
    else if (input.decision === "hold") request.state = "on_hold";
    else if (input.decision === "review_done") request.state = "pending_approval";
    request.updatedAt = iso(now);
    return { request, decision };
  });
}

export async function createClientReviewLink(repo: Repository, userId: string, requestId: string, now = new Date()) {
  return repo.transaction((data) => {
    const request = data.approvalRequests.find((item) => item.id === requestId);
    if (!request) throw new ApiError(404, "NOT_FOUND", "승인 요청을 찾을 수 없습니다.");
    requireManager(data, userId, request.workspaceId);
    const token = randomToken(24);
    data.clientReviewLinks.push({
      id: uid(),
      requestId,
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      revokedAt: null,
      createdAt: iso(now),
    });
    return { url: `/review/${token}`, expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString() };
  });
}

export async function reviewByToken(
  repo: Repository,
  token: string,
  decision?: { decision: "approve" | "request_changes"; reason?: string },
  now = new Date(),
) {
  const tokenHash = sha256(token);
  return repo.transaction((data) => {
    const link = data.clientReviewLinks.find((item) => item.tokenHash === tokenHash);
    if (!link || link.revokedAt || (link.expiresAt && new Date(link.expiresAt).getTime() <= now.getTime())) {
      throw new ApiError(410, "LINK_EXPIRED", "검토 링크를 사용할 수 없습니다.");
    }
    const request = data.approvalRequests.find((item) => item.id === link.requestId);
    if (!request) throw new ApiError(404, "NOT_FOUND", "승인 요청을 찾을 수 없습니다.");
    if (!decision) return { request, decided: false };
    data.approvalDecisions.push({
      id: uid(),
      requestId: request.id,
      actorId: null,
      viaClientLink: true,
      decision: decision.decision,
      reason: decision.reason ?? null,
      snapshot: { state: request.state },
      createdAt: iso(now),
    });
    request.state = decision.decision === "approve" ? "approved" : "changes_requested";
    request.updatedAt = iso(now);
    return { request, decided: true };
  });
}

const STAGE_ORDER: PipelineStage[] = ["collect", "select", "produce", "schedule", "evaluate"];

function modeOf(pipeline: { collectMode: StoredStageMode; selectMode: StoredStageMode; produceMode: StoredStageMode; scheduleMode: StoredStageMode; evaluateMode: StoredStageMode }, stage: PipelineStage): StageMode {
  return {
    collect: pipeline.collectMode,
    select: pipeline.selectMode,
    produce: pipeline.produceMode,
    schedule: pipeline.scheduleMode,
    evaluate: pipeline.evaluateMode,
  }[stage];
}

export async function createPipeline(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    name: string;
    socialAccountId?: string | null;
    collectIntervalHours?: number;
    modes?: Partial<Record<PipelineStage, StageMode>>;
    outputFormat?: "post" | "carousel" | "reels" | null;
  },
  now = new Date(),
) {
  if (!input.name.trim()) throw new ApiError(422, "VALIDATION_ERROR", "파이프라인 이름이 필요합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const snapshot = guardFeature(data, input.workspaceId, "pipelines", now);
    assertWithinLimit("pipelines", countQuota(data, orgIdOf(data, input.workspaceId), "pipelines"), 1, snapshot.limits.pipelines);
    const interval = input.collectIntervalHours ?? minCollectIntervalHours(snapshot.plan);
    if (interval < minCollectIntervalHours(snapshot.plan)) {
      throw new ApiError(403, "PLAN_REQUIRED", "이 플랜에서 허용하는 수집 주기보다 짧습니다.", {
        key: "collectIntervalHours",
        limit: minCollectIntervalHours(snapshot.plan),
      });
    }
    if (input.socialAccountId) requireWorkspaceAccount(data, input.workspaceId, input.socialAccountId);
    const pipeline = {
      id: uid(),
      organizationId: orgIdOf(data, input.workspaceId),
      workspaceId: input.workspaceId,
      socialAccountId: input.socialAccountId ?? null,
      name: input.name.trim(),
      collectMode: input.modes?.collect ?? "auto",
      selectMode: input.modes?.select ?? "approval",
      produceMode: input.modes?.produce ?? "approval",
      scheduleMode: input.modes?.schedule ?? "approval",
      evaluateMode: input.modes?.evaluate ?? "auto",
      outputFormat: input.outputFormat ?? "post",
      selectionCriteria: "",
      collectIntervalHours: interval,
      weeklyDraftCap: 5,
      isPaused: false,
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    data.pipelines.push(pipeline);
    return pipeline;
  });
}

export async function listPipelines(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const pipelines = data.pipelines.filter((item) => item.workspaceId === workspaceId);
    return pipelines.map((pipeline) => ({
      ...pipeline,
      runs: data.pipelineRuns.filter((run) => run.pipelineId === pipeline.id),
    }));
  });
}

export async function runPipeline(repo: Repository, userId: string, pipelineId: string, now = new Date()) {
  return repo.transaction((data) => {
    const pipeline = data.pipelines.find((item) => item.id === pipelineId);
    if (!pipeline) throw new ApiError(404, "NOT_FOUND", "파이프라인을 찾을 수 없습니다.");
    requireWriter(data, userId, pipeline.workspaceId);
    if (pipeline.isPaused) throw new ApiError(409, "CONFLICT", "일시중지된 파이프라인입니다.");
    const runs = [];
    for (const stage of STAGE_ORDER) {
      const mode = modeOf(pipeline, stage);
      const state = stageOutcome(mode);
      let score: number | null = null;
      const payload: Record<string, unknown> = { mode };
      if (stage === "evaluate" && state === "done") {
        const scores = data.postMetrics.map((metric) => reactionScore(metric));
        const mine = reactionScore({ shares: 2, saves: 1, reposts: 1, quotes: 0, likes: 4, comments: 1 });
        score = mine;
        payload.versusMedian = scores.length ? mine / (scores.reduce((sum, value) => sum + value, 0) / scores.length || 1) : 1;
      }
      const run = {
        id: uid(),
        pipelineId,
        stage,
        state,
        payload,
        score,
        startedAt: iso(now),
        finishedAt: state === "done" || state === "paused" ? iso(now) : null,
      };
      data.pipelineRuns.push(run);
      runs.push(run);
      if (state !== "done") break;
    }
    return runs;
  });
}

export async function decidePipelineRun(repo: Repository, userId: string, runId: string, approve: boolean, now = new Date()) {
  return repo.transaction((data) => {
    const run = data.pipelineRuns.find((item) => item.id === runId);
    if (!run) throw new ApiError(404, "NOT_FOUND", "파이프라인 단계를 찾을 수 없습니다.");
    const pipeline = data.pipelines.find((item) => item.id === run.pipelineId);
    if (!pipeline) throw new ApiError(404, "NOT_FOUND", "파이프라인을 찾을 수 없습니다.");
    const member = requireMembership(data, userId, pipeline.workspaceId);
    if (member.role === "client" && member.permissions["pipeline.approve"] !== true) {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "파이프라인 승인 권한이 없습니다.");
    }
    if (run.state !== "waiting_approval") throw new ApiError(409, "CONFLICT", "승인 대기 중인 단계가 아닙니다.");
    run.state = approve ? "done" : "rejected";
    run.finishedAt = iso(now);
    return run;
  });
}

export async function refreshInbox(repo: Repository, userId: string, accountId: string, now = new Date()) {
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === accountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireMembership(data, userId, account.workspaceId);
    guardFeature(data, account.workspaceId, "inbox", now);
    if (account.platform === "x") guardFeature(data, account.workspaceId, "x_dm", now);
    const previous = data.inboxRefreshes.find((item) => item.socialAccountId === accountId);
    if (previous && now.getTime() - new Date(previous.refreshedAt).getTime() < 5 * 60 * 1000) {
      throw new ApiError(429, "RATE_LIMITED", "댓글 새로고침은 5분에 한 번만 할 수 있습니다.");
    }
    if (!data.comments.some((item) => item.socialAccountId === accountId)) {
      data.comments.push(
        {
          id: uid(),
          socialAccountId: accountId,
          postPlatformId: "demo-post",
          platformCommentId: `c-${accountId}`,
          kind: "comment",
          authorHandle: "demo_fan",
          text: "이 글 너무 좋아요",
          postedAt: iso(now),
          isReplied: false,
          isResolved: false,
          isHidden: false,
          parentCommentId: null,
        },
        {
          id: uid(),
          socialAccountId: accountId,
          postPlatformId: "demo-post",
          platformCommentId: `m-${accountId}`,
          kind: "mention",
          authorHandle: "demo_brand",
          text: "브랜드를 언급했어요",
          postedAt: iso(now),
          isReplied: false,
          isResolved: false,
          isHidden: false,
          parentCommentId: null,
        },
      );
    }
    if (!data.conversations.some((item) => item.socialAccountId === accountId)) {
      const conversation = {
        id: uid(),
        socialAccountId: accountId,
        platformThreadId: `dm-${accountId}`,
        participantHandle: "demo_dm",
        lastInboundAt: iso(now),
        isCompleted: false,
      };
      data.conversations.push(conversation);
      data.messages.push({
        id: uid(),
        conversationId: conversation.id,
        platformMessageId: `in-${accountId}`,
        direction: "inbound",
        text: "안녕하세요, 협업 가능할까요?",
        sentAt: iso(now),
      });
    }
    if (previous) previous.refreshedAt = iso(now);
    else data.inboxRefreshes.push({ socialAccountId: accountId, refreshedAt: iso(now) });
    return { comments: data.comments.filter((item) => item.socialAccountId === accountId).length, demo: true };
  });
}

export async function listComments(repo: Repository, userId: string, workspaceId: string, unanswered = false) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    guardFeature(data, workspaceId, "inbox");
    const accountIds = new Set(data.socialAccounts.filter((item) => item.workspaceId === workspaceId).map((item) => item.id));
    return data.comments.filter((item) => accountIds.has(item.socialAccountId) && (!unanswered || !item.isReplied));
  });
}

export async function replyToComment(repo: Repository, userId: string, commentId: string, text: string) {
  if (!text.trim()) throw new ApiError(422, "VALIDATION_ERROR", "답글이 필요합니다.");
  return repo.transaction((data) => {
    const comment = data.comments.find((item) => item.id === commentId);
    if (!comment) throw new ApiError(404, "NOT_FOUND", "댓글을 찾을 수 없습니다.");
    const account = data.socialAccounts.find((item) => item.id === comment.socialAccountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireWriter(data, userId, account.workspaceId);
    comment.isReplied = true;
    return { id: uid(), commentId, text, platform: "mock" };
  });
}

export async function listConversations(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    guardFeature(data, workspaceId, "inbox");
    return data.conversations.filter((conversation) => {
      const account = data.socialAccounts.find((item) => item.id === conversation.socialAccountId && item.workspaceId === workspaceId);
      if (!account) return false;
      return canSeeDirectMessages(account.dmVisibility, userId, account.connectedBy);
    });
  });
}

export async function sendDirectMessage(repo: Repository, userId: string, conversationId: string, text: string, now = new Date()) {
  if (!text.trim()) throw new ApiError(422, "VALIDATION_ERROR", "메시지가 필요합니다.");
  return repo.transaction((data) => {
    const conversation = data.conversations.find((item) => item.id === conversationId);
    if (!conversation) throw new ApiError(404, "NOT_FOUND", "대화를 찾을 수 없습니다.");
    const account = data.socialAccounts.find((item) => item.id === conversation.socialAccountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    const member = requireMembership(data, userId, account.workspaceId);
    if (member.role === "client" && member.permissions["dm.send"] !== true) {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "DM을 보낼 권한이 없습니다.");
    }
    if (!canSeeDirectMessages(account.dmVisibility, userId, account.connectedBy)) {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 DM은 공개 범위 밖입니다.");
    }
    if (account.platform === "x") guardFeature(data, account.workspaceId, "x_dm", now);
    if (!messagingWindowOpen(account.platform, conversation.lastInboundAt, now)) {
      throw new ApiError(422, "MESSAGING_WINDOW_CLOSED", "상대가 보낸 메시지 후 24시간이 지나 답장할 수 없습니다.");
    }
    const message = {
      id: uid(),
      conversationId,
      platformMessageId: `out-${uid()}`,
      direction: "outbound" as const,
      text,
      sentAt: iso(now),
    };
    data.messages.push(message);
    return message;
  });
}

export async function saveReply(repo: Repository, userId: string, input: { workspaceId: string; title?: string; body: string }) {
  if (!input.body.trim()) throw new ApiError(422, "VALIDATION_ERROR", "저장 답변 본문이 필요합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const count = data.savedReplies.filter((item) => item.workspaceId === input.workspaceId).length;
    if (count >= SAVED_REPLY_LIMIT) throw new ApiError(422, "VALIDATION_ERROR", "저장 답변은 200개까지입니다.");
    const reply = { id: uid(), workspaceId: input.workspaceId, title: input.title ?? "", body: input.body, createdAt: iso() };
    data.savedReplies.push(reply);
    return reply;
  });
}

export async function translateText(repo: Repository, userId: string, workspaceId: string, text: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const workspace = workspaceOrThrow(data, workspaceId);
    applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId,
      userId,
      action: "inbox_translate",
      cost: 2,
      refType: "translation",
    });
    return { text: `[번역] ${text}`, creditsCharged: 2, provider: "mock" as const };
  });
}

export async function createAutomation(
  repo: Repository,
  userId: string,
  input: {
    workspaceId: string;
    socialAccountId: string;
    triggerType: "comment" | "dm";
    keywordMode: "any" | "keywords";
    keywords?: string[];
    actions: { type: "dm" | "public_reply" | "hide" | "email_resource" | "lead"; text?: string }[];
  },
) {
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    guardFeature(data, input.workspaceId, "comment_automation");
    requireWorkspaceAccount(data, input.workspaceId, input.socialAccountId);
    if (input.actions.some((action) => action.type === "email_resource")) guardFeature(data, input.workspaceId, "email_resource");
    const automation = {
      id: uid(),
      workspaceId: input.workspaceId,
      socialAccountId: input.socialAccountId,
      triggerType: input.triggerType,
      keywordMode: input.keywordMode,
      keywords: input.keywords ?? [],
      actions: input.actions,
      enabled: true,
      createdAt: iso(),
    };
    data.commentAutomations.push(automation);
    return automation;
  });
}

export async function runAutomation(
  repo: Repository,
  userId: string,
  automationId: string,
  trigger: { platformId: string; text: string; email?: string },
) {
  return repo.transaction((data) => {
    const automation = data.commentAutomations.find((item) => item.id === automationId);
    if (!automation || !automation.enabled) throw new ApiError(404, "NOT_FOUND", "자동화를 찾을 수 없습니다.");
    requireWriter(data, userId, automation.workspaceId);
    requireWorkspaceAccount(data, automation.workspaceId, automation.socialAccountId);
    const existing = data.automationRuns.find((item) => item.automationId === automationId && item.triggerPlatformId === trigger.platformId);
    if (existing) return { duplicate: true, run: existing };
    if (!keywordMatches(automation.keywordMode, automation.keywords, trigger.text)) {
      const skipped = {
        id: uid(),
        automationId,
        triggerPlatformId: trigger.platformId,
        state: "skipped" as const,
        result: { matched: false },
        createdAt: iso(),
      };
      data.automationRuns.push(skipped);
      return { duplicate: false, run: skipped };
    }
    const actions = [];
    for (const action of automation.actions) {
      actions.push(action.type);
      if (action.type === "lead" && trigger.email) {
        data.leads.push({
          id: uid(),
          workspaceId: automation.workspaceId,
          automationId,
          email: trigger.email,
          sourceId: trigger.platformId,
          createdAt: iso(),
        });
      }
      if (action.type === "hide") {
        const comment = data.comments.find(
          (item) => item.platformCommentId === trigger.platformId && item.socialAccountId === automation.socialAccountId,
        );
        if (comment) comment.isHidden = true;
      }
    }
    const run = {
      id: uid(),
      automationId,
      triggerPlatformId: trigger.platformId,
      state: "done" as const,
      result: { actions },
      createdAt: iso(),
    };
    data.automationRuns.push(run);
    return { duplicate: false, run };
  });
}

export async function requestUgcPermission(repo: Repository, userId: string, input: { socialAccountId: string; platformPostId: string }) {
  return repo.transaction((data) => {
    const account = data.socialAccounts.find((item) => item.id === input.socialAccountId);
    if (!account) throw new ApiError(404, "NOT_FOUND", "계정을 찾을 수 없습니다.");
    requireWriter(data, userId, account.workspaceId);
    const existing = data.ugcItems.find((item) => item.socialAccountId === input.socialAccountId && item.platformPostId === input.platformPostId);
    if (existing) return { duplicate: true, item: existing };
    const item = {
      id: uid(),
      socialAccountId: input.socialAccountId,
      platformPostId: input.platformPostId,
      permissionState: "requested" as const,
      evidence: { requestedAt: iso(), channel: "instagram" },
      createdAt: iso(),
    };
    data.ugcItems.push(item);
    return { duplicate: false, item };
  });
}

export async function collectAnalytics(repo: Repository, userId: string, workspaceId: string, rows: { socialAccountId: string; day: string; engagements: number; followers?: number; impressions?: number; reach?: number }[]) {
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    const snapshot = planSnapshot(data, orgIdOf(data, workspaceId));
    if (!featureEnabled(snapshot.plan, "analytics", { trialing: snapshot.trialing })) {
      return { sample: true, stored: 0 };
    }
    for (const row of rows) {
      requireWorkspaceAccount(data, workspaceId, row.socialAccountId);
      const existing = data.analyticsDaily.find((item) => item.socialAccountId === row.socialAccountId && item.day === row.day);
      const next = {
        socialAccountId: row.socialAccountId,
        day: row.day,
        followers: row.followers ?? 0,
        followersGained: 0,
        impressions: row.impressions ?? row.engagements,
        reach: row.reach ?? row.engagements,
        engagements: row.engagements,
      };
      if (existing) Object.assign(existing, next);
      else data.analyticsDaily.push(next);
    }
    return { sample: false, stored: rows.length };
  });
}

export async function analyticsOverview(repo: Repository, userId: string, workspaceId: string, from: string, to: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const window = previousWindow(from, to);
    const snapshot = planSnapshot(data, orgIdOf(data, workspaceId));
    const accountIds = new Set(data.socialAccounts.filter((item) => item.workspaceId === workspaceId).map((item) => item.id));
    const rows = data.analyticsDaily.filter((item) => accountIds.has(item.socialAccountId));
    const sum = (start: number, end: number) => rows.filter((item) => inHalfOpen(item.day, start, end)).reduce((total, item) => total + item.engagements, 0);
    const current = sum(window.from, window.to);
    const previous = sum(window.previousFrom, window.previousTo);
    return {
      sample: !featureEnabled(snapshot.plan, "analytics", { trialing: snapshot.trialing }),
      comparison: compareTotals(current, previous),
    };
  });
}

export async function exportPostMetrics(repo: Repository, userId: string, workspaceId: string, format: "csv" | "json") {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    guardFeature(data, workspaceId, "analytics");
    const accountIds = new Set(data.socialAccounts.filter((item) => item.workspaceId === workspaceId).map((item) => item.id));
    const rows = data.postMetrics
      .filter((item) => accountIds.has(item.socialAccountId))
      .map((item) => ({
        postId: item.postId,
        views: item.views,
        likes: item.likes,
        comments: item.comments,
        shares: item.shares,
        saves: item.saves,
      }));
    if (format === "csv") return { format, body: toCsv(rows) };
    return { format, body: JSON.stringify(rows) };
  });
}

function mockSummary(kind: "report" | "chat", question?: string): { text: string; provider: "mock" | "sandbox" } {
  const hasKey = Boolean(process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY);
  const text = kind === "report"
    ? "지난 기간 참여가 늘었습니다. 앞으로 30일은 저장과 공유가 많았던 형식을 반복하세요."
    : `질문 "${question ?? ""}"에 대한 분석: 참여가 높은 글을 같은 시간대에 다시 발행해 보세요.`;
  return { text, provider: hasKey ? "sandbox" : "mock" };
}

export async function aiAnalytics(repo: Repository, userId: string, workspaceId: string, kind: "report" | "chat", question?: string) {
  const cost = kind === "report" ? 10 : 1;
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    guardFeature(data, workspaceId, "analytics");
    const workspace = workspaceOrThrow(data, workspaceId);
    applyCharge(data, {
      organizationId: workspace.organizationId,
      workspaceId,
      userId,
      action: kind === "report" ? "analytics_ai_report" : "analytics_ai_chat",
      cost,
      refType: "analytics",
    });
    const summary = mockSummary(kind, question);
    return { ...summary, creditsCharged: cost };
  });
}

export async function createClientReport(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; periodStart: string; periodEnd: string; logoText?: string; schedule?: "monthly" | "once"; ai?: boolean },
) {
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    guardFeature(data, input.workspaceId, "client_reports");
    const workspace = workspaceOrThrow(data, input.workspaceId);
    let aiSummary = `${input.periodStart}부터 ${input.periodEnd}까지 성과를 모았습니다.`;
    if (input.ai) {
      applyCharge(data, {
        organizationId: workspace.organizationId,
        workspaceId: input.workspaceId,
        userId,
        action: "client_report_ai",
        cost: 10,
        refType: "client_report",
      });
      aiSummary = mockSummary("report").text;
    }
    const logo = input.logoText ?? workspace.name;
    const pdf = simplePdf([`${logo}\n${aiSummary}`]);
    const token = randomToken(24);
    const report = {
      id: uid(),
      workspaceId: input.workspaceId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      logoText: logo,
      aiSummary,
      pdfBase64: pdf.toString("base64"),
      shareTokenHash: sha256(token),
      schedule: input.schedule ?? "once",
      createdAt: iso(),
    };
    data.clientReports.push(report);
    return { id: report.id, url: `/share/report/${token}`, pdfBase64: report.pdfBase64, schedule: report.schedule };
  });
}

export async function runMonthlyReports(repo: Repository, now = new Date()) {
  return repo.transaction((data) => {
    const month = monthKey(now);
    const created: string[] = [];
    const seeds = data.clientReports.filter((item) => item.schedule === "monthly");
    const workspaces = new Set(seeds.map((item) => item.workspaceId));
    for (const workspaceId of workspaces) {
      const exists = data.clientReports.some((item) => item.workspaceId === workspaceId && item.createdAt.slice(0, 7) === month && item.schedule === "monthly");
      if (exists) continue;
      const workspace = data.workspaces.find((item) => item.id === workspaceId);
      const logo = seeds.find((item) => item.workspaceId === workspaceId)?.logoText ?? workspace?.name ?? "리포트";
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
      const pdf = simplePdf([`${logo}\n${start} ~ ${end} 월간 리포트`]);
      const report = {
        id: uid(),
        workspaceId,
        periodStart: start,
        periodEnd: end,
        logoText: logo,
        aiSummary: "월간 자동 리포트",
        pdfBase64: pdf.toString("base64"),
        shareTokenHash: sha256(randomToken(18)),
        schedule: "monthly" as const,
        createdAt: iso(now),
      };
      data.clientReports.push(report);
      created.push(report.id);
    }
    return { created };
  });
}

export async function readSharedReport(repo: Repository, token: string) {
  const tokenHash = sha256(token);
  return repo.transaction((data) => {
    const report = data.clientReports.find((item) => item.shareTokenHash === tokenHash);
    if (!report) throw new ApiError(404, "NOT_FOUND", "리포트를 찾을 수 없습니다.");
    return { logoText: report.logoText, aiSummary: report.aiSummary, pdfBase64: report.pdfBase64, periodStart: report.periodStart, periodEnd: report.periodEnd };
  });
}

export async function trackCompetitor(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; platform: "threads" | "instagram" | "tiktok"; handle: string; tags?: string[] },
) {
  if ((input.tags?.length ?? 0) > 3) throw new ApiError(422, "VALIDATION_ERROR", "태그는 3개까지입니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    guardFeature(data, input.workspaceId, "competitor_spy");
    const handle = input.handle.replace(/^@/, "").trim();
    if (data.competitors.some((item) => item.workspaceId === input.workspaceId && item.platform === input.platform && item.handle === handle)) {
      throw new ApiError(409, "CONFLICT", "이미 추적 중인 계정입니다.");
    }
    const competitor = {
      id: uid(),
      workspaceId: input.workspaceId,
      platform: input.platform,
      handle,
      profile: { followers: 1200 },
      tags: input.tags ?? [],
      lastRefreshedAt: null,
      createdAt: iso(),
    };
    data.competitors.push(competitor);
    return competitor;
  });
}

export async function refreshCompetitor(repo: Repository, userId: string, competitorId: string, now = new Date()) {
  return repo.transaction((data) => {
    const competitor = data.competitors.find((item) => item.id === competitorId);
    if (!competitor) throw new ApiError(404, "NOT_FOUND", "경쟁 계정을 찾을 수 없습니다.");
    requireWriter(data, userId, competitor.workspaceId);
    if (competitor.lastRefreshedAt && now.getTime() - new Date(competitor.lastRefreshedAt).getTime() < COMPETITOR_REFRESH_MS) {
      throw new ApiError(429, "RATE_LIMITED", "경쟁 계정은 하루 1회만 갱신할 수 있습니다.");
    }
    const snapshot = planSnapshot(data, orgIdOf(data, competitor.workspaceId), now);
    const showSponsored = featureEnabled(snapshot.plan, "sponsored_posts", { trialing: snapshot.trialing });
    if (!data.competitorPosts.some((item) => item.competitorId === competitorId)) {
      data.competitorPosts.push({
        id: uid(),
        competitorId,
        platformPostId: `p-${competitorId}`,
        text: "공개 게시물 샘플",
        metrics: { likes: 20, comments: 3 },
        isSponsored: true,
        postedAt: iso(now),
      });
    }
    competitor.lastRefreshedAt = iso(now);
    return {
      competitor,
      posts: data.competitorPosts
        .filter((item) => item.competitorId === competitorId)
        .map((item) => ({ ...item, isSponsored: showSponsored ? item.isSponsored : null })),
    };
  });
}

export async function createRankTarget(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; keyword: string; targetUrl: string; channel: "blog" | "cafe" | "clip" | "kin" | "place" | "shopping"; checkHourKst: number },
) {
  if (!isRankHour(input.checkHourKst)) throw new ApiError(422, "VALIDATION_ERROR", "확인 시각은 3, 8, 12, 16, 20시 중 하나여야 합니다.");
  const checkHourKst = input.checkHourKst;
  if (!input.keyword.trim() || !input.targetUrl.trim()) throw new ApiError(422, "VALIDATION_ERROR", "키워드와 주소가 필요합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const snapshot = guardFeature(data, input.workspaceId, "naver_rank");
    assertWithinLimit("naverKeywords", countQuota(data, orgIdOf(data, input.workspaceId), "naverKeywords"), 1, snapshot.limits.naverKeywords);
    const target = {
      id: uid(),
      workspaceId: input.workspaceId,
      keyword: input.keyword.trim(),
      targetUrl: input.targetUrl.trim(),
      channel: input.channel,
      checkHourKst,
      createdAt: iso(),
    };
    data.rankTargets.push(target);
    return target;
  });
}

export async function runRankChecks(repo: Repository, now = new Date()) {
  return repo.transaction((data) => {
    const parts = zonedParts(now, "Asia/Seoul");
    const created = [];
    for (const target of data.rankTargets) {
      if (target.checkHourKst !== parts.hour) continue;
      const dayKey = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
      if (data.rankRecords.some((item) => item.targetId === target.id && item.checkedAt.startsWith(dayKey))) continue;
      const checkedAt = iso(now);
      const rank = (sha256(target.keyword).charCodeAt(0) % 10) + 1;
      const record = {
        targetId: target.id,
        checkedAt,
        rank,
        adRank: rank + 1,
        onFirstPage: rank <= 10,
        captureKey: `captures/${target.id}/${checkedAt}.png`,
      };
      data.rankRecords.push(record);
      created.push(record);
    }
    return { created };
  });
}

export async function exportRanks(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const targets = data.rankTargets.filter((item) => item.workspaceId === workspaceId);
    const rows = data.rankRecords
      .filter((item) => targets.some((target) => target.id === item.targetId))
      .map((item) => {
        const target = targets.find((candidate) => candidate.id === item.targetId);
        return { keyword: target?.keyword ?? "", rank: item.rank, adRank: item.adRank, captureKey: item.captureKey, checkedAt: item.checkedAt };
      });
    return { csv: toCsv(rows) };
  });
}

export async function createLinkPage(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; slug: string; title?: string; pixels?: Record<string, string>; password?: string; hideBadge?: boolean },
) {
  const slug = assertSlug(input.slug);
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const snapshot = planSnapshot(data, orgIdOf(data, input.workspaceId));
    assertWithinLimit("linkPages", countQuota(data, orgIdOf(data, input.workspaceId), "linkPages"), 1, snapshot.limits.linkPages);
    if ((input.pixels && Object.keys(input.pixels).length > 0) || input.hideBadge) {
      assertFeature(snapshot.plan, "link_pixels", { trialing: snapshot.trialing });
    }
    if (data.linkPages.some((item) => item.slug === slug)) throw new ApiError(409, "CONFLICT", "이미 사용 중인 아이디입니다.");
    const page = {
      id: uid(),
      workspaceId: input.workspaceId,
      slug,
      title: input.title ?? slug,
      design: {},
      pixels: input.pixels ?? {},
      passwordHash: input.password ? sha256(`link:${input.password}`) : null,
      hideBadge: Boolean(input.hideBadge),
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.linkPages.push(page);
    return page;
  });
}

export async function listLinkPages(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.linkPages
      .filter((item) => item.workspaceId === workspaceId)
      .map((page) => ({
        ...page,
        blocks: data.linkBlocks.filter((block) => block.linkPageId === page.id).length,
        views: data.linkEvents.filter((event) => event.linkPageId === page.id && event.eventType === "view").length,
        clicks: data.linkEvents.filter((event) => event.linkPageId === page.id && event.eventType === "click").length,
      }));
  });
}

export async function addLinkBlock(repo: Repository, userId: string, pageId: string, input: { blockType: string; content: Record<string, unknown> }) {
  return repo.transaction((data) => {
    const page = data.linkPages.find((item) => item.id === pageId);
    if (!page) throw new ApiError(404, "NOT_FOUND", "링크 페이지를 찾을 수 없습니다.");
    requireWriter(data, userId, page.workspaceId);
    const position = data.linkBlocks.filter((item) => item.linkPageId === pageId).length;
    if (position >= 50) throw new ApiError(422, "VALIDATION_ERROR", "링크는 50개까지입니다.");
    const block = { id: uid(), linkPageId: pageId, blockType: input.blockType, position, content: input.content };
    data.linkBlocks.push(block);
    return block;
  });
}

export async function publicLinkPage(repo: Repository, slug: string, password?: string) {
  return repo.transaction((data) => {
    const page = data.linkPages.find((item) => item.slug === slug);
    if (!page) throw new ApiError(404, "NOT_FOUND", "페이지를 찾을 수 없습니다.");
    if (page.passwordHash && sha256(`link:${password ?? ""}`) !== page.passwordHash) {
      throw new ApiError(401, "PASSWORD_REQUIRED", "비밀번호가 필요합니다.");
    }
    const blocks = data.linkBlocks.filter((item) => item.linkPageId === page.id).sort((a, b) => a.position - b.position);
    return { id: page.id, slug: page.slug, title: page.title, blocks, hideBadge: page.hideBadge, pixels: page.pixels };
  });
}

export async function recordLinkEvent(
  repo: Repository,
  slug: string,
  input: { eventType: "view" | "click"; blockId?: string | null; referrerHost?: string | null; visitor?: string },
  now = new Date(),
) {
  return repo.transaction((data) => {
    const page = data.linkPages.find((item) => item.slug === slug);
    if (!page) throw new ApiError(404, "NOT_FOUND", "페이지를 찾을 수 없습니다.");
    data.linkEvents.push({
      id: uid(),
      linkPageId: page.id,
      blockId: input.blockId ?? null,
      eventType: input.eventType,
      referrerHost: input.referrerHost ?? null,
      visitorHash: sha256(input.visitor ?? "anonymous"),
      occurredAt: iso(now),
    });
    return { ok: true };
  });
}

export async function linkStats(repo: Repository, userId: string, pageId: string) {
  return repo.transaction((data) => {
    const page = data.linkPages.find((item) => item.id === pageId);
    if (!page) throw new ApiError(404, "NOT_FOUND", "페이지를 찾을 수 없습니다.");
    requireMembership(data, userId, page.workspaceId);
    const events = data.linkEvents.filter((item) => item.linkPageId === pageId);
    return {
      views: events.filter((item) => item.eventType === "view").length,
      clicks: events.filter((item) => item.eventType === "click").length,
    };
  });
}

function consumeApiCall(data: AppData, organizationId: string, keyId: string, userId: string, now: Date) {
  const snapshot = planSnapshot(data, organizationId, now);
  assertFeature(snapshot.plan, "api", { trialing: snapshot.trialing });
  const keyHit = hitFixedWindow(data.apiRateBuckets, `key:${keyId}`, API_KEY_LIMIT_PER_MINUTE, now);
  if (keyHit.limited) throw new ApiError(429, "RATE_LIMITED", "API 키 분당 호출 한도를 초과했습니다.");
  const userHit = hitFixedWindow(data.apiRateBuckets, `user:${userId}`, API_USER_LIMIT_PER_MINUTE, now);
  if (userHit.limited) throw new ApiError(429, "RATE_LIMITED", "사용자 분당 호출 한도를 초과했습니다.");
  const month = monthKey(now);
  let usage = data.apiUsage.find((item) => item.organizationId === organizationId && item.month === month);
  if (!usage) {
    usage = { organizationId, month, calls: 0 };
    data.apiUsage.push(usage);
  }
  if (snapshot.limits.apiCalls !== null && usage.calls + 1 > snapshot.limits.apiCalls) {
    throw new ApiError(429, "QUOTA_EXCEEDED", "이번 달 API 호출 한도를 초과했습니다.", {
      key: "apiCalls",
      limit: snapshot.limits.apiCalls,
      usage: usage.calls,
    });
  }
  usage.calls += 1;
}

export async function issueApiKey(repo: Repository, userId: string, workspaceId: string, name: string) {
  return repo.transaction((data) => {
    requireManager(data, userId, workspaceId);
    guardFeature(data, workspaceId, "api");
    const active = data.apiKeys.filter((item) => item.workspaceId === workspaceId && item.ownerUserId === userId && !item.revokedAt);
    if (active.length >= 10) throw new ApiError(422, "VALIDATION_ERROR", "API 키는 워크스페이스당 10개까지입니다.");
    const secret = `pk_${randomToken(24)}`;
    const record = {
      id: uid(),
      workspaceId,
      ownerUserId: userId,
      name: name.trim() || "API 키",
      prefix: secret.slice(0, 10),
      keyHash: sha256(secret),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: iso(),
    };
    data.apiKeys.push(record);
    return { id: record.id, prefix: record.prefix, secret };
  });
}

export async function listApiKeys(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    denyClient(member.role, "members");
    return data.apiKeys
      .filter((item) => item.workspaceId === workspaceId && !item.revokedAt)
      .map(({ keyHash: _hash, ...item }) => item);
  });
}

export async function revokeApiKey(repo: Repository, userId: string, keyId: string, now = new Date()) {
  return repo.transaction((data) => {
    const key = data.apiKeys.find((item) => item.id === keyId);
    if (!key) throw new ApiError(404, "NOT_FOUND", "API 키를 찾을 수 없습니다.");
    const member = requireManager(data, userId, key.workspaceId);
    if (key.ownerUserId !== userId && member.role !== "owner" && member.role !== "admin") {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 키를 폐기할 수 없습니다.");
    }
    key.revokedAt = iso(now);
    return { id: key.id, revokedAt: key.revokedAt };
  });
}

function resolveApiKey(data: AppData, secret: string, now: Date) {
  const key = data.apiKeys.find((item) => item.keyHash === sha256(secret) && !item.revokedAt);
  if (!key) throw new ApiError(401, "UNAUTHENTICATED", "API 키가 올바르지 않습니다.");
  const idleFrom = key.lastUsedAt ?? key.createdAt;
  if (now.getTime() - new Date(idleFrom).getTime() > 90 * 24 * 60 * 60 * 1000) {
    throw new ApiError(401, "UNAUTHENTICATED", "90일 동안 사용하지 않아 만료된 키입니다.");
  }
  key.lastUsedAt = iso(now);
  return key;
}

export async function runIdempotentJob(
  repo: Repository,
  secret: string,
  requestId: string,
  payload: Record<string, unknown>,
  now = new Date(),
) {
  if (!requestId.trim()) throw new ApiError(422, "VALIDATION_ERROR", "requestId가 필요합니다.");
  const hash = payloadHash(payload);
  return repo.transaction((data) => {
    const key = resolveApiKey(data, secret, now);
    const member = requireMembership(data, key.ownerUserId, key.workspaceId);
    if (member.role === "client") throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 작업을 할 권한이 없습니다.");
    const existing = data.idempotencyKeys.find((item) => item.workspaceId === key.workspaceId && item.requestId === requestId);
    const decision = resolveIdempotency(existing, hash);
    if (decision.action === "replay") return decision.response;
    if (decision.action === "conflict") throw new ApiError(409, "CONFLICT", "같은 requestId에 다른 입력이 들어왔습니다.");
    consumeApiCall(data, orgIdOf(data, key.workspaceId), key.id, key.ownerUserId, now);
    const response = { jobId: uid(), requestId, status: "accepted", payload };
    data.idempotencyKeys.push({
      id: uid(),
      workspaceId: key.workspaceId,
      requestId,
      payloadHash: hash,
      response,
      createdAt: iso(now),
    });
    return response;
  });
}

export async function issueMcpToken(repo: Repository, secret: string, now = new Date()) {
  return repo.transaction((data) => {
    const key = resolveApiKey(data, secret, now);
    const token = randomToken(24);
    data.oauthAccessTokens.push({
      id: uid(),
      apiKeyId: key.id,
      tokenHash: sha256(token),
      scope: "posteady:full",
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
      createdAt: iso(now),
    });
    return { access_token: token, token_type: "Bearer", scope: "posteady:full", expires_in: 3600 };
  });
}

function bearerActor(data: AppData, authorization: string, now: Date) {
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (token.startsWith("pk_")) return resolveApiKey(data, token, now);
  const access = data.oauthAccessTokens.find((item) => item.tokenHash === sha256(token));
  if (!access || new Date(access.expiresAt).getTime() <= now.getTime()) {
    throw new ApiError(401, "UNAUTHENTICATED", "MCP 토큰이 올바르지 않습니다.");
  }
  const key = data.apiKeys.find((item) => item.id === access.apiKeyId && !item.revokedAt);
  if (!key) throw new ApiError(401, "UNAUTHENTICATED", "MCP 토큰이 올바르지 않습니다.");
  key.lastUsedAt = iso(now);
  return key;
}

export async function handleMcp(repo: Repository, authorization: string, message: { method?: string; params?: { name?: string; arguments?: Record<string, unknown> }; id?: unknown }, now = new Date()) {
  return repo.transaction((data) => {
    if (message.method === "initialize") {
      return { jsonrpc: "2.0", id: message.id ?? null, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "posteady", version: "0.3.0" } } };
    }
    const key = bearerActor(data, authorization, now);
    const member = requireMembership(data, key.ownerUserId, key.workspaceId);
    if (message.method === "tools/list") {
      consumeApiCall(data, orgIdOf(data, key.workspaceId), key.id, key.ownerUserId, now);
      return {
        jsonrpc: "2.0",
        id: message.id ?? null,
        result: { tools: [{ name: "create_pipeline" }, { name: "analytics_overview" }] },
      };
    }
    if (message.method === "tools/call" && message.params?.name === "create_pipeline") {
      if (member.role === "client") throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 작업을 할 권한이 없습니다.");
      consumeApiCall(data, orgIdOf(data, key.workspaceId), key.id, key.ownerUserId, now);
      const args = message.params.arguments ?? {};
      const snapshot = guardFeature(data, key.workspaceId, "pipelines", now);
      assertWithinLimit("pipelines", countQuota(data, orgIdOf(data, key.workspaceId), "pipelines"), 1, snapshot.limits.pipelines);
      const pipeline = {
        id: uid(),
        organizationId: orgIdOf(data, key.workspaceId),
        workspaceId: key.workspaceId,
        socialAccountId: null,
        name: String(args.name ?? "MCP 파이프라인"),
        collectMode: "auto" as const,
        selectMode: "approval" as const,
        produceMode: "approval" as const,
        scheduleMode: "approval" as const,
        evaluateMode: "auto" as const,
        outputFormat: "post" as const,
        selectionCriteria: "",
        collectIntervalHours: minCollectIntervalHours(snapshot.plan),
        weeklyDraftCap: 5,
        isPaused: false,
        createdAt: iso(now),
        updatedAt: iso(now),
      };
      data.pipelines.push(pipeline);
      return { jsonrpc: "2.0", id: message.id ?? null, result: { pipelineId: pipeline.id } };
    }
    throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 MCP 요청입니다.");
  });
}

export async function saveNotificationPreferences(
  repo: Repository,
  userId: string,
  input: { email?: boolean; webPush?: boolean; kakao?: boolean },
) {
  return repo.transaction((data) => {
    const existing = data.notificationPreferences.find((item) => item.userId === userId);
    const next = {
      userId,
      email: input.email ?? existing?.email ?? true,
      webPush: input.webPush ?? existing?.webPush ?? false,
      kakao: input.kakao ?? existing?.kakao ?? false,
    };
    if (existing) Object.assign(existing, next);
    else data.notificationPreferences.push(next);
    return next;
  });
}

export function dispatchPlanNotification(
  data: AppData,
  input: { workspaceId: string; userId: string | null; kind: "publish_failed" | "account_disconnected" | "approval_turn"; subject: string; body: string },
  now = new Date(),
) {
  const workspace = data.workspaces.find((item) => item.id === input.workspaceId);
  if (!workspace) return [];
  const prefs = input.userId ? data.notificationPreferences.find((item) => item.userId === input.userId) : undefined;
  const snapshot = planSnapshot(data, workspace.organizationId, now);
  const kakaoAllowed = featureEnabled(snapshot.plan, "kakao", { trialing: snapshot.trialing });
  const kakaoConfigured = Boolean(process.env.KAKAO_ALIMTALK_KEY);
  const channels: { channel: "web_push" | "kakao"; delivery: "mock" | "live" }[] = [];
  if (prefs?.webPush) channels.push({ channel: "web_push", delivery: "mock" });
  if (prefs?.kakao && kakaoAllowed) channels.push({ channel: "kakao", delivery: kakaoConfigured ? "live" : "mock" });
  const created = [];
  for (const channel of channels) {
    const notice = {
      id: uid(),
      organizationId: workspace.organizationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      kind: input.kind,
      channel: channel.channel,
      to: [],
      subject: input.subject,
      body: input.body,
      delivery: channel.delivery,
      createdAt: iso(now),
    };
    data.notifications.push(notice);
    created.push(notice);
  }
  return created;
}

export async function saveLocalizationSetting(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; language: string; country?: string | null; toneGuideline?: string; closingCta?: string; requiredPhrases?: string[]; accountGroupId?: string | null },
) {
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    const existing = data.localizations.find((item) => item.workspaceId === input.workspaceId && item.language === input.language && item.accountGroupId === (input.accountGroupId ?? null));
    if (existing) {
      existing.country = input.country ?? existing.country;
      existing.toneGuideline = input.toneGuideline ?? existing.toneGuideline;
      existing.closingCta = input.closingCta ?? existing.closingCta;
      existing.requiredPhrases = input.requiredPhrases ?? existing.requiredPhrases;
      existing.updatedAt = iso();
      return existing;
    }
    const record = {
      id: uid(),
      workspaceId: input.workspaceId,
      accountGroupId: input.accountGroupId ?? null,
      language: input.language,
      country: input.country ?? null,
      toneGuideline: input.toneGuideline ?? "",
      closingCta: input.closingCta ?? "",
      requiredPhrases: input.requiredPhrases ?? [],
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.localizations.push(record);
    return record;
  });
}

export function localizationFor(data: AppData, workspaceId: string, language: string, accountGroupId?: string | null) {
  return (
    data.localizations.find((item) => item.workspaceId === workspaceId && item.language === language && item.accountGroupId === (accountGroupId ?? null)) ??
    data.localizations.find((item) => item.workspaceId === workspaceId && item.language === language && !item.accountGroupId) ??
    null
  );
}

export function localizeBody(data: AppData, workspaceId: string, language: string, body: string, accountGroupId?: string | null) {
  return applyLocalization(body, localizationFor(data, workspaceId, language, accountGroupId));
}

export async function listProducts(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.products.filter((item) => item.workspaceId === workspaceId);
  });
}

export async function updateProduct(
  repo: Repository,
  userId: string,
  productId: string,
  input: { name?: string; price?: string; purchaseUrl?: string; allowedClaims?: string[] },
) {
  return repo.transaction((data) => {
    const product = data.products.find((item) => item.id === productId);
    if (!product) throw new ApiError(404, "NOT_FOUND", "제품을 찾을 수 없습니다.");
    requireWriter(data, userId, product.workspaceId);
    if (input.name !== undefined) product.name = input.name;
    if (input.price !== undefined) product.price = input.price;
    if (input.purchaseUrl !== undefined) product.purchaseUrl = input.purchaseUrl;
    if (input.allowedClaims) product.allowedClaims = input.allowedClaims;
    product.updatedAt = iso();
    return product;
  });
}

export function recordOps(data: AppData, input: { level?: "info" | "error"; kind: string; message: string; traceId?: string; meta?: Record<string, unknown> }, now = new Date()) {
  const event = {
    id: uid(),
    level: input.level ?? "info",
    kind: input.kind,
    message: input.message,
    traceId: input.traceId ?? uid(),
    meta: input.meta ?? {},
    createdAt: iso(now),
  };
  data.opsEvents.push(event);
  return event;
}

export async function opsDashboard(repo: Repository, userId: string, workspaceId: string, now = new Date()) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    denyClient(member.role, "billing");
    const posts = data.posts.filter((item) => item.workspaceId === workspaceId);
    const postIds = new Set(posts.map((item) => item.id));
    const jobs = data.publishJobs.filter((item) => postIds.has(item.postId));
    const published = jobs.filter((item) => item.status === "published").length;
    const failed = jobs.filter((item) => item.status === "failed").length;
    const queued = jobs.filter((item) => item.status === "queued").map((item) => item.runAfter);
    return {
      publishFailureRate: failureRate(published, failed),
      queueLagMs: queueLagMs(queued, now),
      published,
      failed,
      events: data.opsEvents.slice(-20),
    };
  });
}

export async function scanOpsAlerts(repo: Repository, workspaceId: string, threshold = 0.5, now = new Date()) {
  return repo.transaction((data) => {
    const posts = data.posts.filter((item) => item.workspaceId === workspaceId);
    const postIds = new Set(posts.map((item) => item.id));
    const jobs = data.publishJobs.filter((item) => postIds.has(item.postId));
    const rate = failureRate(jobs.filter((item) => item.status === "published").length, jobs.filter((item) => item.status === "failed").length);
    if (rate < threshold) return { alerted: false, rate };
    const event = recordOps(data, { level: "error", kind: "publish_failure_rate", message: `발행 실패율 ${rate}`, meta: { rate, workspaceId } }, now);
    const workspace = workspaceOrThrow(data, workspaceId);
    data.notifications.push({
      id: uid(),
      organizationId: workspace.organizationId,
      workspaceId,
      userId: null,
      kind: "ops_alert",
      channel: "log",
      to: [],
      subject: "발행 실패율 경고",
      body: event.message,
      delivery: "mock",
      createdAt: iso(now),
    });
    return { alerted: true, rate, event };
  });
}
