import { CalendarBoard } from "@/components/calendar-board";
import { requireAppContext } from "@/server/context";
import { listAccounts } from "@/server/domain/accounts";
import { listPosts } from "@/server/domain/posts";
import { getRepository } from "@/server/repository";

export default async function CalendarPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [posts, accounts] = await Promise.all([
    listPosts(repo, ctx.user.id, { workspaceId: ctx.workspace.id }),
    listAccounts(repo, ctx.user.id, ctx.workspace.id),
  ]);
  return <CalendarBoard posts={posts} accounts={accounts} timezone={ctx.workspace.timezone} />;
}
