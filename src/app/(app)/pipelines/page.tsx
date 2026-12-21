import Link from "next/link";
import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { listPipelines } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

const STAGES = [
  ["collect", "수집"],
  ["select", "선별"],
  ["produce", "제작"],
  ["schedule", "예약"],
  ["evaluate", "평가"],
] as const;

export default async function PipelinesPage() {
  const ctx = await requireAppContext();
  let pipelines: Awaited<ReturnType<typeof listPipelines>> = [];
  let message = "";
  try {
    pipelines = await listPipelines(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "파이프라인을 불러오지 못했습니다.";
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">자동화 파이프라인</h1>
        <p className="mt-2 text-sm text-[#6d675e]">수집 → 선별 → 제작 → 예약 → 평가. 단계마다 자동 또는 승인 대기를 고릅니다.</p>
      </header>
      <section className="grid gap-3 md:grid-cols-5">
        {STAGES.map(([key, label]) => (
          <article key={key} className="panel p-4">
            <p className="text-xs text-[#6d675e]">{key}</p>
            <p className="mt-1 text-lg font-semibold">{label}</p>
          </article>
        ))}
      </section>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      {pipelines.length === 0 && !message ? <p className="panel p-6 text-sm text-[#6d675e]">아직 파이프라인이 없습니다. 기본값은 수집·평가 자동, 선별·제작·예약은 승인 대기입니다.</p> : null}
      <div className="space-y-3">
        {pipelines.map((pipeline) => (
          <article key={pipeline.id} className="panel p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{pipeline.name}</h2>
              <span className="text-sm text-[#6d675e]">{pipeline.isPaused ? "일시중지" : `수집 ${pipeline.collectIntervalHours}시간`}</span>
            </div>
            <p className="mt-2 text-sm text-[#5c564c]">최근 실행 {pipeline.runs.length}단계</p>
          </article>
        ))}
      </div>
      <Link href="/approvals" className="btn btn-secondary">승인 함으로</Link>
    </div>
  );
}
