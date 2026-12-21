"use client";

import { useEffect, useState } from "react";
import { Button, TextInput } from "@/components/ui";
import { validateMediaUpload } from "@/lib/media-limits";

interface Folder { id: string; name: string }
interface Asset { id: string; fileName: string; mimeType: string; bytes: number; tags: string[]; folderId: string | null }

export default function MediaPage() {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [media, setMedia] = useState<Asset[]>([]);
  const [folderName, setFolderName] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function reload() {
    const [folderRes, mediaRes] = await Promise.all([fetch("/api/v1/media/folders"), fetch("/api/v1/media")]);
    const folderBody = await folderRes.json();
    const mediaBody = await mediaRes.json();
    setFolders(folderBody.folders ?? []);
    setMedia(mediaBody.media ?? []);
  }

  useEffect(() => {
    void reload();
  }, []);

  async function createFolder(event: React.FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/v1/media/folders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: folderName }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "폴더를 만들지 못했습니다.");
      return;
    }
    setFolderName("");
    setError("");
    await reload();
  }

  async function upload(file: File) {
    setError("");
    setMessage("");
    const problem = validateMediaUpload(file.type || "application/octet-stream", file.size);
    if (problem) {
      setError(problem);
      return;
    }
    const created = await fetch("/api/v1/media/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type,
        bytes: file.size,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        folderId: folders[0]?.id ?? null,
      }),
    });
    const createdBody = await created.json();
    if (!created.ok) {
      setError(createdBody.error?.message || "업로드를 시작하지 못했습니다.");
      return;
    }
    const put = await fetch(createdBody.uploadUrl, { method: "PUT", body: file });
    const putBody = await put.json();
    if (!put.ok) {
      setError(putBody.error?.message || "파일을 올리지 못했습니다.");
      return;
    }
    const confirmed = await fetch(`/api/v1/media/uploads/${createdBody.upload.id}/confirm`, { method: "POST" });
    const confirmedBody = await confirmed.json();
    if (!confirmed.ok) {
      setError(confirmedBody.error?.message || "업로드 확인에 실패했습니다.");
      return;
    }
    setMessage("라이브러리에 저장했습니다.");
    await reload();
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">미디어</h1>
        <p className="text-sm text-[#6d675e]">업로드 URL은 5분, 확인하지 않은 파일은 24시간 뒤 만료됩니다. JPEG 8MB, PNG/WebP 20MB, GIF 15MB, 영상 4GB.</p>
      </header>
      <form className="flex flex-wrap gap-2" onSubmit={createFolder}>
        <TextInput value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="새 폴더 이름" />
        <Button type="submit" variant="secondary">폴더 만들기</Button>
      </form>
      <label className="block text-sm">
        태그 (쉼표로 구분)
        <TextInput className="mt-1" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="제품, 봄" />
      </label>
      <label className="btn btn-primary cursor-pointer">
        파일 올리기
        <input
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </label>
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      {message ? <p className="text-sm text-moss-700">{message}</p> : null}
      <div className="flex flex-wrap gap-2 text-sm">
        {folders.map((folder) => <span key={folder.id} className="rounded-full bg-white px-3 py-1">{folder.name}</span>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {media.map((item) => (
          <article key={item.id} className="panel p-4 text-sm">
            <p className="font-semibold">{item.fileName}</p>
            <p className="text-[#6d675e]">{item.mimeType} · {Math.ceil(item.bytes / 1024)}KB</p>
            <p className="mt-2">{item.tags.join(", ") || "태그 없음"}</p>
          </article>
        ))}
      </div>
      {media.length === 0 ? <p className="text-sm text-[#6d675e]">아직 확인된 파일이 없습니다.</p> : null}
    </div>
  );
}
