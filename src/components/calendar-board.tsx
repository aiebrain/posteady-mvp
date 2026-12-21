"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/labels";
import { PLATFORM_META, type Platform } from "@/lib/platforms";
import type { PostStatus } from "@/lib/publish-state";
import { dateKeyInTimeZone, formatInTimeZone, zonedLocalToUtc, zonedParts } from "@/lib/time";

interface PostItem {
  id: string;
  socialAccountId: string;
  body: string;
  status: PostStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  failureMessage: string | null;
  isTemplate: boolean;
  canResumeThread?: boolean;
}

interface Account {
  id: string;
  platform: Platform;
  displayName: string | null;
}

const TABS = [
  { id: "scheduled", label: "예약된" },
  { id: "published", label: "게시된" },
  { id: "draft", label: "임시 저장된" },
  { id: "template", label: "템플릿" },
] as const;

export function CalendarBoard({ posts, accounts, timezone }: { posts: PostItem[]; accounts: Account[]; timezone: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("scheduled");
  const [mode, setMode] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);

  const accountName = (id: string) => {
    const account = accounts.find((item) => item.id === id);
    return account ? `${PLATFORM_META[account.platform].label} · ${account.displayName}` : "계정";
  };

  const visible = posts.filter((post) => {
    if (tab === "template") return post.isTemplate;
    if (tab === "draft") return post.status === "draft" && !post.isTemplate;
    if (tab === "published") return post.status === "published" || post.status === "sent_to_inbox";
    return post.status === "scheduled" || post.status === "failed" || post.status === "needs_check";
  });

  const parts = zonedParts(cursor, timezone);
  const monthLabel = new Intl.DateTimeFormat("ko-KR", { timeZone: timezone, year: "numeric", month: "long" }).format(cursor);

  const cells = useMemo(() => {
    const first = zonedLocalToUtc(`${parts.year}-${String(parts.month).padStart(2, "0")}-01T00:00`, timezone);
    const firstParts = zonedParts(first, timezone);
    const startOffset = (firstParts.day === 1 ? new Date(first).getUTCDay() : 0);
    void startOffset;
    const gridStart = new Date(first);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" }).format(first);
    const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const pad = map[weekday] ?? 0;
    gridStart.setUTCDate(gridStart.getUTCDate() - pad);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(first.getTime() + (index - pad) * 24 * 60 * 60 * 1000);
      const key = dateKeyInTimeZone(date.toISOString(), timezone);
      return { key, label: Number(key.slice(-2)), inMonth: key.startsWith(`${parts.year}-${String(parts.month).padStart(2, "0")}`) };
    });
  }, [parts.year, parts.month, timezone]);

  const weekDays = useMemo(() => {
    const key = dateKeyInTimeZone(cursor.toISOString(), timezone);
    const midnight = zonedLocalToUtc(`${key}T00:00`, timezone);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" }).format(midnight);
    const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const mondayOffset = ((map[weekday] ?? 0) + 6) % 7;
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(midnight.getTime() + (index - mondayOffset) * 24 * 60 * 60 * 1000);
      return { key: dateKeyInTimeZone(date.toISOString(), timezone), date };
    });
  }, [cursor, timezone]);

  async function movePost(postId: string, dayKey: string, hour = 9) {
    const post = posts.find((item) => item.id === postId);
    if (!post) return;
    const previous = post.scheduledAt ? zonedParts(new Date(post.scheduledAt), timezone) : null;
    const minute = previous?.minute ?? 0;
    const useHour = hour ?? previous?.hour ?? 9;
    const local = `${dayKey}T${String(useHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const scheduledAt = zonedLocalToUtc(local, timezone).toISOString();
    const response = await fetch(`/api/v1/posts/${postId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scheduledAt }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "시간을 바꾸지 못했습니다.");
      return;
    }
    setError("");
    router.refresh();
  }

  function onDropDay(event: React.DragEvent, dayKey: string, hour?: number) {
    event.preventDefault();
    const postId = event.dataTransfer.getData("text/post-id");
    setDragging(null);
    if (postId) void movePost(postId, dayKey, hour);
  }

  const failures = posts.filter((post) => post.status === "failed" || post.status === "needs_check");

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">캘린더</h1>
          <p className="text-sm text-[#6d675e]">{timezone} 기준. 예약 카드는 끌어다 날짜를 바꿀 수 있습니다.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setMode("month")}>월</Button>
          <Button type="button" variant="secondary" onClick={() => setMode("week")}>주</Button>
          <Button type="button" variant="secondary" onClick={() => setCursor(new Date(cursor.getTime() - (mode === "week" ? 7 : 30) * 86400000))}>이전</Button>
          <Button type="button" variant="secondary" onClick={() => setCursor(new Date())}>오늘</Button>
          <Button type="button" variant="secondary" onClick={() => setCursor(new Date(cursor.getTime() + (mode === "week" ? 7 : 30) * 86400000))}>다음</Button>
        </div>
      </header>
      <div className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button key={item.id} type="button" className={`rounded-full px-3 py-1 text-sm ${tab === item.id ? "bg-moss-950 text-white" : "bg-white"}`} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
        <form action="/api/v1/publish/tick" method="post" onSubmit={async (event) => {
          event.preventDefault();
          await fetch("/api/v1/publish/tick", { method: "POST" });
          router.refresh();
        }}>
          <Button type="submit" variant="secondary">예약 실행</Button>
        </form>
      </div>
      {failures.length > 0 ? (
        <section className="panel space-y-2 p-4">
          <h2 className="font-semibold">실패와 확인</h2>
          {failures.map((post) => (
            <div key={post.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fde8e4] px-3 py-2 text-sm">
              <div>
                <Badge tone={post.status === "needs_check" ? "warn" : "bad"}>{STATUS_LABEL[post.status]}</Badge>
                <p className="mt-1">{post.failureMessage || "이유를 확인하지 못했습니다."}</p>
              </div>
              {post.canResumeThread ? (
                <Button type="button" variant="secondary" onClick={async () => {
                  const response = await fetch(`/api/v1/posts/${post.id}/continue-thread`, { method: "POST" });
                  const body = await response.json();
                  if (!response.ok) setError(body.error?.message || "이어서 올리지 못했습니다.");
                  router.refresh();
                }}>이어서 올리기</Button>
              ) : null}
              <Button type="button" variant="secondary" onClick={() => {
                const soon = new Date(Date.now() + 10 * 60 * 1000);
                const key = dateKeyInTimeZone(soon.toISOString(), timezone);
                const part = zonedParts(soon, timezone);
                void movePost(post.id, key, part.hour);
              }}>재예약</Button>
            </div>
          ))}
        </section>
      ) : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      {visible.length === 0 ? (
        <section className="panel p-8">
          <p className="text-lg font-semibold">표시할 게시물이 없습니다</p>
          <a href="/composer" className="btn btn-primary mt-4 inline-flex">새 게시물</a>
        </section>
      ) : null}
      <p className="text-sm font-semibold">{monthLabel}</p>
      {mode === "month" ? (
        <div className="grid grid-cols-7 gap-1">
          {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
            <div key={day} className="px-1 text-xs text-[#6d675e]">{day}</div>
          ))}
          {cells.map((cell) => (
            <div
              key={cell.key}
              className="calendar-cell"
              data-drop={dragging ? "true" : "false"}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => onDropDay(event, cell.key)}
            >
              <p className={`text-xs ${cell.inMonth ? "" : "text-[#b0a89c]"}`}>{cell.label}</p>
              {visible.filter((post) => post.scheduledAt && dateKeyInTimeZone(post.scheduledAt, timezone) === cell.key).map((post) => (
                <article
                  key={post.id}
                  draggable={post.status === "scheduled" || post.status === "failed"}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/post-id", post.id);
                    setDragging(post.id);
                  }}
                  className="mt-1 cursor-grab rounded-lg bg-white px-1.5 py-1 text-[11px] shadow-sm"
                >
                  <p className="truncate font-semibold">{accountName(post.socialAccountId)}</p>
                  <p className="truncate">{post.body || STATUS_LABEL[post.status]}</p>
                </article>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-2">
          {weekDays.map((day) => (
            <div key={day.key} className="space-y-1">
              <p className="text-xs font-semibold">{formatInTimeZone(day.date.toISOString(), timezone).split(" ").slice(0, 3).join(" ")}</p>
              {Array.from({ length: 10 }, (_, index) => index + 8).map((hour) => (
                <div
                  key={hour}
                  className="min-h-10 rounded-lg border border-dashed border-[#e4dccf] bg-white/70 px-1 py-1 text-[10px] text-[#8a8378]"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => onDropDay(event, day.key, hour)}
                >
                  {hour}:00
                  {visible.filter((post) => {
                    if (!post.scheduledAt || dateKeyInTimeZone(post.scheduledAt, timezone) !== day.key) return false;
                    return zonedParts(new Date(post.scheduledAt), timezone).hour === hour;
                  }).map((post) => (
                    <p
                      key={post.id}
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData("text/post-id", post.id)}
                      className="mt-1 cursor-grab rounded bg-[#e7f6ef] px-1 text-[11px] text-ink"
                    >
                      {post.body.slice(0, 24) || STATUS_LABEL[post.status]}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <section className="panel p-4">
        <h2 className="font-semibold">목록</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {visible.map((post) => (
            <li key={post.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0e9dd] py-2">
              <div>
                <Badge tone={post.status === "failed" ? "bad" : post.status === "published" ? "good" : "neutral"}>{post.isTemplate ? "템플릿" : STATUS_LABEL[post.status]}</Badge>
                <p className="mt-1">{post.body || "(본문 없음)"}</p>
                <p className="text-xs text-[#6d675e]">{accountName(post.socialAccountId)} {post.scheduledAt ? `· ${formatInTimeZone(post.scheduledAt, timezone)}` : ""}</p>
                {post.failureMessage ? <p className="text-xs text-[#9f2d20]">{post.failureMessage}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
