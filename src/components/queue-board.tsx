"use client";

import { useEffect, useState } from "react";
import { Button, TextArea, TextInput } from "@/components/ui";

interface Account { id: string; displayName: string | null; platform: string; username: string | null }
interface Slot { id: string; weekday: number; localTime: string }
interface RowError { row: number; field: string; message: string }

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function QueueBoard() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const [weekday, setWeekday] = useState(1);
  const [localTime, setLocalTime] = useState("09:00");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [next, setNext] = useState("");
  const [csv, setCsv] = useState("계정,본문,미디어,예약 시각,첫 댓글,게시 유형,제목,공개 범위\n");
  const [errors, setErrors] = useState<RowError[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetch("/api/v1/accounts").then(async (response) => {
      const body = await response.json();
      const list = body.accounts ?? [];
      setAccounts(list);
      if (list[0]) setAccountId(list[0].id);
    });
  }, []);

  async function loadSlots(id: string) {
    const response = await fetch(`/api/v1/accounts/${id}/posting-slots`);
    const body = await response.json();
    setSlots(body.slots ?? []);
  }

  useEffect(() => {
    if (accountId) void loadSlots(accountId);
  }, [accountId]);

  async function saveSlot(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const nextSlots = [...slots.map((slot) => ({ weekday: slot.weekday, localTime: slot.localTime })), { weekday, localTime }];
    const response = await fetch(`/api/v1/accounts/${accountId}/posting-slots`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slots: nextSlots }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "시간표를 저장하지 못했습니다.");
      return;
    }
    setSlots(body.slots ?? []);
    setNotice("요일·시간을 발행 시간표에 넣었습니다.");
  }

  async function fillNext() {
    const response = await fetch(`/api/v1/accounts/${accountId}/next-slot`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "빈 시간을 찾지 못했습니다.");
      return;
    }
    setNext(body.scheduledAt);
    setNotice("다음 빈 시간을 찾았습니다. 이미 예약된 시각은 건너뜁니다.");
  }

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setErrors([]);
    const response = await fetch("/api/v1/posts/bulk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "bulk.csv", csv }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "대량 예약을 등록하지 못했습니다.");
      return;
    }
    setErrors(body.import?.rowErrors ?? []);
    setNotice(`유효 ${body.import?.validRows ?? 0}줄, 오류 ${body.import?.failedRows ?? 0}줄. 한도는 200줄입니다.`);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">발행 시간표</h1>
        <p className="text-sm text-[#6d675e]">계정별 요일과 시간을 정하고, 다음 빈 칸을 채우거나 CSV로 한 번에 최대 200줄까지 예약합니다.</p>
      </header>
      <section className="panel space-y-3 p-5">
        <label className="block text-sm">계정
          <select className="field mt-1" aria-label="시간표 계정" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName} · {account.platform}</option>)}
          </select>
        </label>
        <form className="flex flex-wrap items-end gap-2" onSubmit={saveSlot}>
          <label className="text-sm">요일
            <select className="field mt-1" aria-label="요일" value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>
              {DAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select>
          </label>
          <label className="text-sm">시간
            <TextInput className="mt-1" aria-label="시간" value={localTime} onChange={(event) => setLocalTime(event.target.value)} />
          </label>
          <Button type="submit">슬롯 추가</Button>
          <Button type="button" variant="secondary" onClick={() => void fillNext()}>다음 빈 시간</Button>
        </form>
        <ul className="text-sm">
          {slots.length === 0 ? <li className="text-[#6d675e]">등록된 시간이 없습니다.</li> : null}
          {slots.map((slot) => <li key={slot.id}>{DAYS[slot.weekday]} {slot.localTime}</li>)}
        </ul>
        {next ? <p className="text-sm">다음 빈 시간: {next}</p> : null}
      </section>
      <form className="panel space-y-3 p-5" onSubmit={upload}>
        <h2 className="font-semibold">CSV·엑셀 대량 예약</h2>
        <p className="text-sm text-[#6d675e]">열: 계정, 본문, 미디어, 예약 시각, 첫 댓글, 게시 유형, 제목, 공개 범위. 200줄을 넘으면 전체를 거절하고, 줄마다 오류를 돌려줍니다.</p>
        <TextArea aria-label="CSV" value={csv} onChange={(event) => setCsv(event.target.value)} />
        <Button type="submit">업로드</Button>
        {errors.length > 0 ? (
          <ul className="space-y-1 text-sm text-[#9f2d20]">
            {errors.map((item, index) => <li key={`${item.row}-${index}`}>{item.row}행 {item.field}: {item.message}</li>)}
          </ul>
        ) : null}
      </form>
      {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
    </div>
  );
}
