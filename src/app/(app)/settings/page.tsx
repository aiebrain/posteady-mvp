"use client";

import { useEffect, useState } from "react";
import { Button, TextInput } from "@/components/ui";
import { formatInTimeZone } from "@/lib/time";

const ZONES = ["Asia/Seoul", "Asia/Tokyo", "America/Los_Angeles", "America/New_York", "Europe/London", "UTC"];

interface Workspace {
  id: string;
  name: string;
  language: string;
  timezone: string;
  defaultAccountId: string | null;
  kind: string;
}

interface Account { id: string; displayName: string | null; platform: string }

export default function SettingsPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [groupName, setGroupName] = useState("");
  const [newName, setNewName] = useState("");
  const [message, setMessage] = useState("");
  const [now, setNow] = useState("");

  async function reload() {
    const me = await fetch("/api/auth/me").then((response) => response.json());
    setWorkspace(me.workspace);
    const accountsBody = await fetch("/api/v1/accounts").then((response) => response.json());
    setAccounts(accountsBody.accounts ?? []);
    const groupsBody = await fetch(`/api/v1/workspaces/${me.workspace.id}/groups`).then((response) => response.json());
    setGroups(groupsBody.groups ?? []);
    setNow(formatInTimeZone(new Date().toISOString(), me.workspace.timezone));
  }

  useEffect(() => { void reload(); }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!workspace) return;
    const response = await fetch(`/api/v1/workspaces/${workspace.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workspace),
    });
    const body = await response.json();
    if (!response.ok) {
      setMessage(body.error?.message || "저장하지 못했습니다.");
      return;
    }
    setMessage(`저장했습니다. 현재 시각은 ${formatInTimeZone(new Date().toISOString(), body.workspace.timezone)} 입니다.`);
    setNow(formatInTimeZone(new Date().toISOString(), body.workspace.timezone));
  }

  async function addWorkspace(event: React.FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: newName, timezone: workspace?.timezone ?? "Asia/Seoul", language: "ko" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setMessage(body.error?.message || "워크스페이스를 만들지 못했습니다.");
      return;
    }
    await fetch("/api/v1/workspaces/active", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId: body.workspace.id }),
    });
    setNewName("");
    window.location.href = "/settings";
  }

  async function addGroup(event: React.FormEvent) {
    event.preventDefault();
    if (!workspace) return;
    await fetch(`/api/v1/workspaces/${workspace.id}/groups`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: groupName }),
    });
    setGroupName("");
    await reload();
  }

  if (!workspace) return <p>설정을 불러오는 중</p>;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">워크스페이스 설정</h1>
        <p className="text-sm text-[#6d675e]">화면은 한국어가 기본이고, 날짜는 워크스페이스 시간대로 보여 줍니다. 지금 {now}</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={save}>
        <label className="block text-sm">이름
          <TextInput className="mt-1" value={workspace.name} onChange={(event) => setWorkspace({ ...workspace, name: event.target.value })} />
        </label>
        <label className="block text-sm">언어
          <select className="field mt-1" value={workspace.language} onChange={(event) => setWorkspace({ ...workspace, language: event.target.value })}>
            <option value="ko">한국어</option>
            <option value="en">English</option>
            <option value="ja">日本語</option>
          </select>
        </label>
        <label className="block text-sm">타임존
          <select className="field mt-1" value={workspace.timezone} onChange={(event) => setWorkspace({ ...workspace, timezone: event.target.value })}>
            {ZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </label>
        <label className="block text-sm">기본 계정
          <select className="field mt-1" value={workspace.defaultAccountId ?? ""} onChange={(event) => setWorkspace({ ...workspace, defaultAccountId: event.target.value || null })}>
            <option value="">없음</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName}</option>)}
          </select>
        </label>
        <Button type="submit">저장</Button>
        {message ? <p className="text-sm">{message}</p> : null}
      </form>
      <section className="panel p-5">
        <h2 className="font-semibold">계정 그룹</h2>
        <ul className="mt-2 text-sm">{groups.map((group) => <li key={group.id}>{group.name}</li>)}</ul>
        <form className="mt-3 flex gap-2" onSubmit={addGroup}>
          <TextInput value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="브랜드 또는 고객사" />
          <Button type="submit" variant="secondary">추가</Button>
        </form>
      </section>
      <section className="panel p-5">
        <h2 className="font-semibold">워크스페이스 추가</h2>
        <form className="mt-3 flex gap-2" onSubmit={addWorkspace}>
          <TextInput value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="새 워크스페이스" />
          <Button type="submit" variant="secondary">만들고 전환</Button>
        </form>
      </section>
    </div>
  );
}
