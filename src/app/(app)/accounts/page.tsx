import { AccountsManager } from "@/components/accounts-manager";
import { requireAppContext } from "@/server/context";
import { listAccounts } from "@/server/domain/accounts";
import { listGroups } from "@/server/domain/workspaces";
import { getRepository } from "@/server/repository";

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reason?: string; connected?: string; reconnected?: string }>;
}) {
  const ctx = await requireAppContext();
  const query = await searchParams;
  const repo = getRepository();
  const [accounts, groups] = await Promise.all([
    listAccounts(repo, ctx.user.id, ctx.workspace.id),
    listGroups(repo, ctx.user.id, ctx.workspace.id),
  ]);
  const notice = query.connected
    ? { tone: "good" as const, text: "계정을 연결했습니다. 토큰은 암호화되어 저장됩니다." }
    : query.reconnected
      ? { tone: "good" as const, text: "재연결했습니다. 기존 글과 페르소나는 그대로입니다." }
      : query.reason
        ? { tone: "bad" as const, text: query.reason }
        : undefined;
  return <AccountsManager accounts={accounts} groups={groups} notice={notice} />;
}
