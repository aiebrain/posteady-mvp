import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { opsDashboard } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

export default async function OpsPage() {
  const ctx = await requireAppContext();
  let ops: Awaited<ReturnType<typeof opsDashboard>> | null = null;
  let message = "";
  try {
    ops = await opsDashboard(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "운영 현황을 불러오지 못했습니다.";
  }
  const rate = ops ? Math.round(ops.publishFailureRate * 1000) / 10 : 0;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">운영 현황</h1>
        <p className="mt-2 text-sm text-[#6d675e]">발행 실패율과 대기열 지연을 확인합니다. 외부 수집기가 없으면 경고는 로그로 남깁니다.</p>
      </header>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      <section className="grid gap-3 md:grid-cols-3">
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">발행 실패율</p><p className="text-3xl font-semibold">{rate}%</p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">큐 지연</p><p className="text-3xl font-semibold">{ops?.queueLagMs ?? 0}<span className="text-base">ms</span></p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">처리</p><p className="text-3xl font-semibold">{ops?.published ?? 0}<span className="text-base"> / 실패 {ops?.failed ?? 0}</span></p></article>
      </section>
      <section className="panel p-4">
        <h2 className="font-semibold">최근 로그</h2>
        {ops && ops.events.length === 0 ? <p className="mt-2 text-sm text-[#6d675e]">기록된 운영 이벤트가 없습니다.</p> : null}
        <ul className="mt-2 space-y-2 text-sm">
          {ops?.events.map((event) => (
            <li key={event.id}>{event.level} · {event.kind} · {event.message}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
