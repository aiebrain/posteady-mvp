"use client";

import clsx from "clsx";
import { useEffect } from "react";
import {
  Activity,
  CalendarDays,
  Clapperboard,
  Coins,
  Fingerprint,
  GalleryHorizontalEnd,
  ImageIcon,
  Inbox,
  LayoutDashboard,
  Library,
  Link2,
  PenLine,
  Scale,
  Settings,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { SessionContext } from "@/server/domain/auth";

const NAV = [
  { href: "/dashboard", label: "대시보드", icon: LayoutDashboard },
  { href: "/composer", label: "작성", icon: PenLine },
  { href: "/calendar", label: "캘린더", icon: CalendarDays },
  { href: "/studio", label: "스튜디오", icon: Sparkles },
  { href: "/ideas", label: "아이디어", icon: Library },
  { href: "/drafts", label: "초안", icon: Sparkles },
  { href: "/carousels", label: "카드뉴스", icon: GalleryHorizontalEnd },
  { href: "/videos", label: "영상", icon: Clapperboard },
  { href: "/queue", label: "시간표", icon: Timer },
  { href: "/brand", label: "브랜드 규칙", icon: Scale },
  { href: "/personas", label: "페르소나", icon: Fingerprint },
  { href: "/media", label: "미디어", icon: ImageIcon },
  { href: "/accounts", label: "계정 연결", icon: Link2 },
  { href: "/pipelines", label: "파이프라인", icon: Workflow },
  { href: "/approvals", label: "승인", icon: ShieldCheck },
  { href: "/inbox", label: "인박스", icon: Inbox },
  { href: "/analytics", label: "분석", icon: Activity },
  { href: "/links", label: "링크 페이지", icon: Link2 },
  { href: "/members", label: "멤버", icon: Users },
  { href: "/billing", label: "결제", icon: Coins },
  { href: "/ops", label: "운영", icon: Activity },
  { href: "/credits", label: "크레딧", icon: Coins },
  { href: "/settings", label: "설정", icon: Settings },
];

export function AppShell({ ctx, children }: { ctx: SessionContext; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  async function switchWorkspace(workspaceId: string) {
    await fetch("/api/v1/workspaces/active", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId }),
    });
    router.refresh();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[260px_1fr]">
      <aside className="hidden bg-moss-950 text-white md:flex md:flex-col md:px-4 md:py-5">
        <Link href="/dashboard" className="px-2">
          <p className="font-display text-2xl tracking-tight">포스테디</p>
          <p className="text-xs text-[#b7d2c6]">Post Steady, Grow Steady</p>
        </Link>
        <label className="mt-6 block px-2 text-xs text-[#9fb8ad]">워크스페이스</label>
        <select
          className="mt-2 w-full rounded-xl border border-white/10 bg-white/10 px-3 py-2 text-sm"
          value={ctx.workspace.id}
          onChange={(event) => switchWorkspace(event.target.value)}
          aria-label="워크스페이스 전환"
        >
          {ctx.workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id} className="text-ink">
              {workspace.name}
            </option>
          ))}
        </select>
        <nav className="mt-6 space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className="nav-link" data-active={active}>
                <Icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto px-2 pt-6 text-sm text-[#c9ddd4]">
          <p className="font-semibold text-white">{ctx.user.name}</p>
          <p className="truncate text-xs">{ctx.user.email}</p>
          <button className="btn btn-ghost mt-3 px-0 text-sm text-[#d7ebe3]" onClick={logout} type="button">
            로그아웃
          </button>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-3 border-b border-[#e6dfd2] px-4 py-3 md:hidden">
          <Link href="/dashboard" className="font-display text-xl">포스테디</Link>
          <select
            className="field max-w-[55%] py-2"
            value={ctx.workspace.id}
            onChange={(event) => switchWorkspace(event.target.value)}
            aria-label="워크스페이스 전환"
          >
            {ctx.workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-2 overflow-x-auto px-3 py-2 md:hidden">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className={clsx("shrink-0 rounded-full px-3 py-1 text-sm", pathname === item.href ? "bg-moss-700 text-white" : "bg-white")}>
              {item.label}
            </Link>
          ))}
        </div>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
