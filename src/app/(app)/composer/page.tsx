import { ComposerForm } from "@/components/composer-form";
import { requireAppContext } from "@/server/context";
import { listAccounts } from "@/server/domain/accounts";
import { listMedia } from "@/server/domain/media";
import { listGroups } from "@/server/domain/workspaces";
import { getRepository } from "@/server/repository";

export default async function ComposerPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [accounts, media, groups] = await Promise.all([
    listAccounts(repo, ctx.user.id, ctx.workspace.id),
    listMedia(repo, ctx.user.id, ctx.workspace.id),
    listGroups(repo, ctx.user.id, ctx.workspace.id),
  ]);
  return (
    <ComposerForm
      accounts={accounts}
      media={media.map((item) => ({ id: item.id, fileName: item.fileName, mimeType: item.mimeType, bytes: item.bytes, durationSec: item.durationSec }))}
      groups={groups}
      timezone={ctx.workspace.timezone}
      defaultAccountId={ctx.workspace.defaultAccountId}
    />
  );
}
