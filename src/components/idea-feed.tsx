"use client";

import { useEffect, useState } from "react";
import { Button, TextArea, TextInput } from "@/components/ui";

interface Source { id: string; title: string; url: string; sourceType: string; lastFetchedAt: string | null; fetchStatus: string | null }
interface Item { id: string; title: string; body: string; url: string; sourceId: string }

export function IdeaFeed() {
  const [sources, setSources] = useState<Source[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [url, setUrl] = useState("https://example.com/feed.xml");
  const [sourceType, setSourceType] = useState("rss");
  const [opml, setOpml] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const [sourceRes, itemRes] = await Promise.all([fetch("/api/v1/idea-sources"), fetch("/api/v1/idea-items")]);
    setSources((await sourceRes.json()).sources ?? []);
    setItems((await itemRes.json()).items ?? []);
  }

  useEffect(() => { void reload(); }, []);

  async function addSource(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/idea-sources", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceType, url, title: url }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "소스를 등록하지 못했습니다.");
      return;
    }
    setNotice("소스를 등록했습니다. RSS·Atom은 약 30분, Instagram·TikTok·Reddit은 약 1시간마다 갱신합니다.");
    await reload();
  }

  async function fetchNow(sourceId: string) {
    setError("");
    const response = await fetch("/api/v1/idea-sources/fetch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceId, force: true }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "피드를 가져오지 못했습니다.");
      return;
    }
    setNotice(`새 글 ${body.items?.length ?? 0}건을 가져왔습니다.`);
    await reload();
  }

  async function importOpml() {
    const response = await fetch("/api/v1/idea-sources/opml", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ xml: opml }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "OPML을 가져오지 못했습니다.");
      return;
    }
    setNotice(`OPML에서 ${body.sources?.length ?? 0}개를 가져왔습니다. 한도를 넘는 주소는 제외됩니다.`);
    await reload();
  }

  async function recycle(id: string) {
    const response = await fetch(`/api/v1/idea-items/${id}/recycle`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const body = await response.json();
    if (!response.ok) setError(body.error?.message || "재활용하지 못했습니다.");
    else setNotice("수집 글을 소재와 초안으로 옮겼습니다.");
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">아이디어 피드</h1>
        <p className="text-sm text-[#6d675e]">RSS, Atom과 채널 소스를 등록하고 OPML로 넣고 뺍니다. 크리에이터 15, 프로 50, 팩토리 200개입니다.</p>
      </header>
      <form className="panel grid gap-3 p-5 md:grid-cols-[160px_1fr_auto]" onSubmit={addSource}>
        <select className="field" aria-label="소스 종류" value={sourceType} onChange={(event) => setSourceType(event.target.value)}>
          {["rss", "atom", "youtube", "instagram", "x", "threads", "tiktok", "reddit", "github", "google_keyword"].map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
        <TextInput aria-label="소스 주소" value={url} onChange={(event) => setUrl(event.target.value)} />
        <Button type="submit">소스 등록</Button>
      </form>
      <section className="panel space-y-3 p-5">
        <h2 className="font-semibold">OPML</h2>
        <TextArea aria-label="OPML" value={opml} onChange={(event) => setOpml(event.target.value)} placeholder="<opml>..." />
        <div className="flex gap-2">
          <Button type="button" onClick={() => void importOpml()}>가져오기</Button>
          <a className="btn btn-secondary" href="/api/v1/idea-sources/opml">내보내기</a>
        </div>
      </section>
      {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-2">
          <h2 className="font-semibold">소스 {sources.length}</h2>
          {sources.length === 0 ? <p className="text-sm text-[#6d675e]">등록된 소스가 없습니다.</p> : null}
          {sources.map((source) => (
            <article key={source.id} className="panel p-4 text-sm">
              <p className="font-semibold">{source.title}</p>
              <p className="truncate text-[#6d675e]">{source.sourceType} · {source.url}</p>
              <button className="mt-2 text-xs font-semibold text-moss-700" type="button" onClick={() => void fetchNow(source.id)}>지금 가져오기</button>
            </article>
          ))}
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">수집 글</h2>
          {items.length === 0 ? <p className="text-sm text-[#6d675e]">아직 가져온 글이 없습니다.</p> : null}
          {items.map((item) => (
            <article key={item.id} className="panel p-4 text-sm">
              <p className="font-semibold">{item.title}</p>
              <p className="mt-1 text-[#5c564c]">{item.body}</p>
              <button className="mt-2 text-xs font-semibold text-moss-700" type="button" onClick={() => void recycle(item.id)}>초안으로 재활용</button>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
