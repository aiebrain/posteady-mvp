import Link from "next/link";
import { PLATFORM_META, PLATFORMS } from "@/lib/platforms";

const STEPS = [
  { title: "수집", body: "계정과 브랜드 설명을 바탕으로 말할 거리를 고릅니다." },
  { title: "제작", body: "페르소나에 맞춘 초안을 고치고 채널별로 나눕니다." },
  { title: "예약", body: "워크스페이스 시간대로 골라 두면 UTC로 저장됩니다." },
  { title: "발행", body: "채널마다 따로 올라가고, 한 곳의 실패가 다른 곳을 막지 않습니다." },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <header className="flex items-center justify-between">
        <div>
          <p className="font-display text-2xl">포스테디</p>
          <p className="text-xs text-[#6d675e]">Post Steady, Grow Steady</p>
        </div>
        <div className="flex gap-2">
          <Link href="/login" className="btn btn-secondary">로그인</Link>
          <Link href="/login?mode=signup" className="btn btn-primary">무료로 시작</Link>
        </div>
      </header>
      <section className="grid items-end gap-10 py-16 md:grid-cols-[1.3fr_0.7fr]">
        <div>
          <p className="text-sm font-semibold text-moss-700">마케터·대행사를 위한 SNS 마케팅 자동화</p>
          <h1 className="mt-3 max-w-xl font-display text-5xl leading-[1.15] tracking-tight md:text-6xl">
            몰래 쓰게 되는<br />발행 작업대
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#4e4942]">
            Threads, X, LinkedIn, Instagram, TikTok, YouTube, Facebook.
            계정은 비밀번호 없이 공식 로그인으로 연결하고, 글은 채널별로 나눠 예약합니다.
          </p>
          <div className="mt-8 flex gap-3">
            <Link href="/login?mode=signup" className="btn btn-primary">7일 체험 시작</Link>
            <Link href="/login" className="btn btn-secondary">작업 공간 열기</Link>
          </div>
        </div>
        <div className="panel p-5">
          <p className="text-sm font-semibold">오늘 확인할 일</p>
          <ul className="mt-4 space-y-3 text-sm">
            <li className="rounded-2xl bg-[#f7f3ea] px-3 py-3">재연동이 필요한 계정 0</li>
            <li className="rounded-2xl bg-[#f7f3ea] px-3 py-3">다가오는 예약이 캘린더에 놓입니다.</li>
            <li className="rounded-2xl bg-[#f7f3ea] px-3 py-3">실패 이유는 게시물 카드에 남습니다.</li>
          </ul>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-4">
        {STEPS.map((step, index) => (
          <article key={step.title} className="panel p-4">
            <p className="text-xs font-bold text-moss-700">0{index + 1}</p>
            <h2 className="mt-2 text-xl font-semibold">{step.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5f594f]">{step.body}</p>
          </article>
        ))}
      </section>
      <section className="mt-8 flex flex-wrap gap-2">
        {PLATFORMS.map((platform) => (
          <span key={platform} className="rounded-full border border-[#e4dccf] bg-white px-3 py-1 text-sm">
            {PLATFORM_META[platform].label}
            <span className="ml-2 text-[#8a8378]">{PLATFORM_META[platform].sync ? "동기" : "비동기"}</span>
          </span>
        ))}
      </section>
    </div>
  );
}
