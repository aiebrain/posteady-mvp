import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { listMembers } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

const ROLE_LABEL: Record<string, string> = { owner: "소유자", admin: "관리자", member: "멤버", client: "클라이언트" };

export default async function MembersPage() {
  const ctx = await requireAppContext();
  let result: Awaited<ReturnType<typeof listMembers>> | null = null;
  let message = "";
  try {
    result = await listMembers(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "멤버를 불러오지 못했습니다.";
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">멤버 · 권한</h1>
        <p className="mt-2 text-sm text-[#6d675e]">클라이언트는 결제와 멤버 목록을 볼 수 없습니다. 역할과 세부 권한은 프로 이상에서 관리합니다.</p>
      </header>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      <ul className="space-y-2">
        {result?.members.map((member) => (
          <li key={member.userId} className="panel flex items-center justify-between p-4 text-sm">
            <span>{member.name} · {member.email}</span>
            <span>{ROLE_LABEL[member.role] ?? member.role}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
