import { creditSummary } from "@/server/domain/credits";
import { requireAppContext } from "@/server/context";
import { getRepository } from "@/server/repository";
import { formatInTimeZone } from "@/lib/time";

export default async function CreditsPage() {
  const ctx = await requireAppContext();
  const summary = await getRepository().transaction((data) => creditSummary(data, ctx.organization.id));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">크레딧</h1>
        <p className="text-sm text-[#6d675e]">월 크레딧을 먼저 쓰고, 그다음 충전 크레딧을 씁니다. 잔액은 0 아래로 내려가지 않습니다.</p>
      </header>
      <section className="grid gap-3 md:grid-cols-3">
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">월·체험</p><p className="text-3xl font-semibold">{summary.monthly}</p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">충전</p><p className="text-3xl font-semibold">{summary.purchased}</p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">합계</p><p className="text-3xl font-semibold">{summary.total}</p></article>
      </section>
      <section className="panel overflow-x-auto p-4">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-[#6d675e]">
              <th className="py-2">시각</th>
              <th>작업</th>
              <th>변동</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {summary.ledger.slice(0, 30).map((row) => (
              <tr key={row.id} className="border-t border-[#f0e9dd]">
                <td className="py-2">{formatInTimeZone(row.createdAt, ctx.workspace.timezone)}</td>
                <td>{row.action}</td>
                <td>{row.delta}</td>
                <td>{row.status === "refunded" ? "환불" : "차감"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {summary.ledger.length === 0 ? <p className="text-sm text-[#6d675e]">아직 사용 내역이 없습니다.</p> : null}
      </section>
    </div>
  );
}
