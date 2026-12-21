import { dateKeyInTimeZone, zonedLocalToUtc } from "@/lib/time";
import type { Repository } from "@/server/repository";
import { requireMembership, workspaceOrThrow } from "@/server/domain/access";
import { toPublicAccount } from "@/server/domain/accounts";
import { toPublicPost } from "@/server/domain/posts";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export async function getDashboard(repo: Repository, userId: string, workspaceId: string, now = new Date()) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    const workspace = workspaceOrThrow(data, workspaceId);
    const accounts = data.socialAccounts.filter((account) => account.workspaceId === workspaceId).map(toPublicAccount);
    const posts = data.posts.filter((post) => post.workspaceId === workspaceId);
    const todayKey = dateKeyInTimeZone(now.toISOString(), workspace.timezone);
    const start = zonedLocalToUtc(`${todayKey}T00:00`, workspace.timezone);
    const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    const upcoming = posts
      .filter((post) => post.status === "scheduled" && post.scheduledAt)
      .filter((post) => {
        const time = new Date(post.scheduledAt ?? 0).getTime();
        return time >= start.getTime() && time < end.getTime();
      })
      .sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""))
      .slice(0, 5)
      .map((post) => toPublicPost(post));
    const needsAttention = posts
      .filter((post) => post.status === "failed" || post.status === "needs_check")
      .map((post) => toPublicPost(post));
    const reconnect = accounts.filter((account) => account.status === "reconnect_required");
    return {
      workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone, language: workspace.language },
      empty: accounts.length === 0,
      accounts,
      upcoming,
      actionItems: {
        failedPosts: needsAttention,
        reconnectAccounts: reconnect,
        total: needsAttention.length + reconnect.length,
      },
    };
  });
}
