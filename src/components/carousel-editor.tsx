"use client";

import { useEffect, useState } from "react";
import { Button, TextArea } from "@/components/ui";

interface Slide {
  id: string;
  position: number;
  canvas: { background: string; elements: { id: string; type: "text" | "shape" | "image"; text: string; x: number; y: number; w: number; h: number; rotation: number; fill: string }[] };
}
interface Carousel { id: string; ratio: string; creditsCharged: number; templateId: string | null }

const RATIOS = ["1:1", "3:4", "4:5", "9:16", "16:9"];

export function CarouselEditor({ initialId }: { initialId?: string }) {
  const [source, setSource] = useState("표지 문장\n문제가 여기 있습니다\n이렇게 풀 수 있습니다\n저장해 두세요");
  const [ratio, setRatio] = useState("4:5");
  const [carousel, setCarousel] = useState<Carousel | null>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [active, setActive] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(id: string) {
    const response = await fetch(`/api/v1/carousels/${id}`);
    const body = await response.json();
    if (!response.ok) return;
    setCarousel(body.carousel);
    setSlides(body.slides ?? []);
    setRatio(body.carousel?.ratio ?? "4:5");
  }

  useEffect(() => {
    if (initialId) void load(initialId);
  }, [initialId]);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/carousels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source, ratio, templateId: "posteady-clean" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "카드뉴스를 만들지 못했습니다.");
      return;
    }
    setNotice(`카드뉴스를 만들었습니다. ${body.creditsCharged}크레딧을 사용했고 이미지 렌더는 무료입니다.`);
    await load(body.carousel.id);
  }

  const slide = slides.find((item) => item.position === active) ?? slides[0];

  async function editText(text: string) {
    if (!carousel || !slide) return;
    const elements = slide.canvas.elements.map((element, index) => index === 0 ? { ...element, text } : element);
    const response = await fetch(`/api/v1/carousels/${carousel.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ position: slide.position, elements }),
    });
    if (!response.ok) {
      const body = await response.json();
      setError(body.error?.message || "슬라이드를 고치지 못했습니다.");
      return;
    }
    setSlides((current) => current.map((item) => item.position === slide.position ? { ...item, canvas: { ...item.canvas, elements } } : item));
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">카드뉴스</h1>
        <p className="text-sm text-[#6d675e]">생성은 20크레딧입니다. 비율과 템플릿을 고르고, 슬라이드 글자를 캔버스에서 바로 고친 뒤 ZIP 또는 PDF로 받습니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={generate}>
        <div className="flex flex-wrap gap-2">
          {RATIOS.map((item) => (
            <Button key={item} type="button" variant={ratio === item ? "primary" : "secondary"} onClick={() => setRatio(item)}>{item}</Button>
          ))}
        </div>
        <TextArea aria-label="카드뉴스 자료" value={source} onChange={(event) => setSource(event.target.value)} />
        <Button type="submit">카드뉴스 생성 · 20</Button>
      </form>
      {carousel && slide ? (
        <div className="grid gap-4 lg:grid-cols-[180px_minmax(0,1fr)_260px]">
          <aside className="space-y-2">
            {slides.map((item) => (
              <button key={item.id} type="button" className={`block w-full rounded-2xl border px-3 py-2 text-left text-sm ${item.position === slide.position ? "border-moss-700 bg-[#e7f6ef]" : "border-[#e4dccf] bg-white"}`} onClick={() => setActive(item.position)}>
                {item.position}장
              </button>
            ))}
          </aside>
          <div className="panel flex min-h-[420px] items-center justify-center p-6" style={{ background: slide.canvas.background }}>
            <p className="max-w-md text-center text-3xl font-semibold leading-snug" style={{ color: slide.canvas.elements[0]?.fill }}>{slide.canvas.elements[0]?.text}</p>
          </div>
          <aside className="panel space-y-3 p-4">
            <p className="text-sm">비율 {carousel.ratio} · 템플릿 {carousel.templateId}</p>
            <label className="block text-sm">슬라이드 문구
              <TextArea className="mt-1" aria-label="슬라이드 문구" value={slide.canvas.elements[0]?.text ?? ""} onChange={(event) => void editText(event.target.value)} />
            </label>
            <a className="btn btn-secondary w-full" href={`/api/v1/carousels/${carousel.id}/export`}>ZIP 받기</a>
            <a className="btn btn-secondary w-full" href={`/api/v1/carousels/${carousel.id}/export?format=pdf`}>PDF 받기</a>
            <Button type="button" onClick={async () => {
              const response = await fetch(`/api/v1/carousels/${carousel.id}/post`, { method: "POST" });
              const body = await response.json();
              if (!response.ok) setError(body.error?.message || "작성기로 보내지 못했습니다.");
              else setNotice("카드뉴스 문구를 초안으로 보냈습니다.");
            }}>게시물로 만들기</Button>
          </aside>
        </div>
      ) : <p className="text-sm text-[#6d675e]">아직 만든 카드뉴스가 없습니다.</p>}
      {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
    </div>
  );
}
