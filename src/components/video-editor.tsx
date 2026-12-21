"use client";

import { useState } from "react";
import { Button, TextArea, TextInput } from "@/components/ui";

interface Scene { id: string; text: string; narration: string; durationSec: number }
interface Track { id: string; kind: string; label: string; startSec: number; durationSec: number; text?: string }
interface Video {
  id: string;
  script: string;
  scenes: Scene[];
  timeline: { tracks: Track[] };
  durationSec: number;
  outputRatio: string;
}

export function VideoEditor() {
  const [source, setSource] = useState("오늘 바로 쓸 수 있는 한 장면");
  const [video, setVideo] = useState<Video | null>(null);
  const [tab, setTab] = useState<"outline" | "timeline">("outline");
  const [renderNote, setRenderNote] = useState("");
  const [error, setError] = useState("");
  const [durationSec, setDurationSec] = useState("120");
  const [bytes, setBytes] = useState("50000000");
  const [clips, setClips] = useState<{ id: string; startSec: number; endSec: number; reason: string; layout: string }[]>([]);

  async function createReel(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/videos/reels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source, reelType: "talking" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "릴스를 만들지 못했습니다.");
      return;
    }
    setVideo(body.video);
    setRenderNote(`대본을 만들었습니다. ${body.creditsCharged}크레딧.`);
  }

  async function saveTimeline() {
    if (!video) return;
    const response = await fetch(`/api/v1/videos/${video.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ script: video.script, scenes: video.scenes, timeline: video.timeline }),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error?.message || "타임라인을 저장하지 못했습니다.");
    else {
      setVideo(body.video);
      setRenderNote("타임라인을 저장했습니다.");
    }
  }

  async function render() {
    if (!video) return;
    const response = await fetch(`/api/v1/videos/${video.id}/renders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ variant: "mp4" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "렌더에 실패했습니다. 실패하면 크레딧은 환불됩니다.");
      return;
    }
    setRenderNote(`${body.width}×${body.height} MP4를 만들었습니다. 이번 렌더 ${body.creditsCharged}크레딧. 입력이 같으면 다시 만들 때 무료입니다. (${body.renderer})`);
  }

  async function analyzeLongform(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/long-videos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "longform.mp4", durationSec: Number(durationSec), bytes: Number(bytes) }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "롱폼을 분석하지 못했습니다.");
      return;
    }
    setClips(body.clips ?? []);
    setRenderNote(`분석 ${body.creditsCharged}크레딧. 3시간·10GB를 넘으면 거절합니다.`);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">릴스·쇼츠</h1>
        <p className="text-sm text-[#6d675e]">대본, 장면, 내레이션, 타임라인, 자막을 맞춘 뒤 1080×1920 MP4로 렌더합니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={createReel}>
        <TextArea aria-label="릴스 소재" value={source} onChange={(event) => setSource(event.target.value)} />
        <Button type="submit">대본 만들기 · 10</Button>
      </form>
      {video ? (
        <section className="panel space-y-4 p-5">
          <div className="flex gap-2">
            <Button type="button" variant={tab === "outline" ? "primary" : "secondary"} onClick={() => setTab("outline")}>개요</Button>
            <Button type="button" variant={tab === "timeline" ? "primary" : "secondary"} onClick={() => setTab("timeline")}>타임라인</Button>
          </div>
          {tab === "outline" ? (
            <div className="space-y-3">
              <label className="block text-sm">대본
                <TextArea className="mt-1" aria-label="대본" value={video.script} onChange={(event) => setVideo({ ...video, script: event.target.value })} />
              </label>
              {video.scenes.map((scene, index) => (
                <div key={scene.id} className="rounded-2xl bg-white p-3 text-sm">
                  <p className="font-semibold">장면 {index + 1} · {scene.durationSec}초</p>
                  <TextInput className="mt-2" aria-label={`장면 ${index + 1} 자막`} value={scene.text} onChange={(event) => {
                    const scenes = video.scenes.map((item) => item.id === scene.id ? { ...item, text: event.target.value } : item);
                    setVideo({ ...video, scenes });
                  }} />
                  <p className="mt-2 text-[#5c564c]">내레이션: {scene.narration}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {video.timeline.tracks.map((track) => (
                <div key={track.id} className="grid grid-cols-[88px_1fr] items-center gap-3 text-sm">
                  <span>{track.kind === "media" ? "미디어" : track.kind === "voice" ? "음성" : track.kind === "text" ? "자막" : "효과음"}</span>
                  <div className="h-8 rounded-full bg-[#e7f6ef]" style={{ width: `${Math.max(20, track.durationSec * 8)}%` }} />
                </div>
              ))}
              <p className="text-xs text-[#6d675e]">출력 {video.outputRatio} · {video.durationSec}초. YouTube·Instagram·TikTok 데드존은 9:16 가장자리에 남깁니다.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void saveTimeline()}>편집 저장</Button>
            <Button type="button" onClick={() => void render()}>MP4 렌더</Button>
          </div>
        </section>
      ) : null}
      <form className="panel space-y-3 p-5" onSubmit={analyzeLongform}>
        <h2 className="font-semibold">롱폼 → 숏폼</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">길이(초)
            <TextInput className="mt-1" aria-label="롱폼 길이" value={durationSec} onChange={(event) => setDurationSec(event.target.value)} />
          </label>
          <label className="text-sm">용량(바이트)
            <TextInput className="mt-1" aria-label="롱폼 용량" value={bytes} onChange={(event) => setBytes(event.target.value)} />
          </label>
        </div>
        <Button type="submit" variant="secondary">분석 시작</Button>
        <ul className="space-y-2 text-sm">
          {clips.map((clip) => (
            <li key={clip.id} className="rounded-2xl bg-white px-3 py-2">{clip.startSec}–{clip.endSec}초 · {clip.reason} · {clip.layout}</li>
          ))}
        </ul>
      </form>
      {renderNote ? <p className="text-sm text-moss-700">{renderNote}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
    </div>
  );
}
