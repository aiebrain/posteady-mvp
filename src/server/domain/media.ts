import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "fs";
import path from "path";
import { ApiError } from "@/lib/errors";
import { dataDir } from "@/server/data-dir";
import { uid } from "@/lib/ids";
import { UNCONFIRMED_UPLOAD_TTL_MS, UPLOAD_URL_TTL_MS, validateMediaUpload } from "@/lib/media-limits";
import type { Repository } from "@/server/repository";
import type { AppData, MediaAssetRecord } from "@/server/repository/types";
import { requireMembership, requireWriter } from "@/server/domain/access";
import { assertStorageQuota } from "@/server/domain/phase3";

function iso(date = new Date()): string {
  return date.toISOString();
}

export function mediaDir(): string {
  return path.join(dataDir(), "media");
}

export function expireUnconfirmedUploads(data: AppData, now = new Date()): number {
  let expired = 0;
  for (const asset of data.mediaAssets) {
    if (asset.uploadStatus === "confirmed" || asset.uploadStatus === "expired") continue;
    const age = now.getTime() - new Date(asset.createdAt).getTime();
    if (age >= UNCONFIRMED_UPLOAD_TTL_MS) {
      asset.uploadStatus = "expired";
      asset.updatedAt = iso(now);
      expired += 1;
    }
  }
  return expired;
}

export function toPublicMedia(asset: MediaAssetRecord) {
  return {
    id: asset.id,
    workspaceId: asset.workspaceId,
    folderId: asset.folderId,
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    bytes: asset.bytes,
    width: asset.width,
    height: asset.height,
    durationSec: asset.durationSec,
    uploadStatus: asset.uploadStatus,
    tags: asset.tags,
    createdAt: asset.createdAt,
  };
}

export async function createUpload(
  repo: Repository,
  userId: string,
  input: { workspaceId: string; fileName: string; mimeType: string; bytes: number; folderId?: string | null; tags?: string[] },
) {
  const problem = validateMediaUpload(input.mimeType, input.bytes);
  if (problem) throw new ApiError(422, "VALIDATION_ERROR", problem);
  return repo.transaction((data) => {
    requireWriter(data, userId, input.workspaceId);
    assertStorageQuota(data, input.workspaceId, input.bytes);
    if (input.folderId) {
      const folder = data.mediaFolders.find((item) => item.id === input.folderId && item.workspaceId === input.workspaceId);
      if (!folder) throw new ApiError(422, "VALIDATION_ERROR", "폴더를 찾을 수 없습니다.");
    }
    const now = new Date();
    const asset: MediaAssetRecord = {
      id: uid(),
      workspaceId: input.workspaceId,
      folderId: input.folderId ?? null,
      storageKey: "",
      fileName: input.fileName.trim() || "file",
      mimeType: input.mimeType.toLowerCase(),
      bytes: input.bytes,
      width: null,
      height: null,
      durationSec: null,
      origin: "upload",
      uploadStatus: "pending",
      uploadUrlExpiresAt: iso(new Date(now.getTime() + UPLOAD_URL_TTL_MS)),
      tags: input.tags ?? [],
      createdBy: userId,
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    asset.storageKey = path.join(asset.workspaceId, asset.id);
    data.mediaAssets.push(asset);
    return {
      upload: toPublicMedia(asset),
      uploadUrl: `/api/v1/media/uploads/${asset.id}/raw`,
      expiresIn: 300,
    };
  });
}

export async function writeUpload(repo: Repository, userId: string, assetId: string, bytes: Buffer) {
  const asset = await repo.transaction((data) => {
    expireUnconfirmedUploads(data);
    const found = data.mediaAssets.find((item) => item.id === assetId);
    if (!found) throw new ApiError(404, "NOT_FOUND", "업로드를 찾을 수 없습니다.");
    requireWriter(data, userId, found.workspaceId);
    if (found.uploadStatus === "expired") throw new ApiError(422, "VALIDATION_ERROR", "만료된 업로드입니다.");
    if (found.uploadStatus === "confirmed") throw new ApiError(409, "CONFLICT", "이미 확인된 파일입니다.");
    if (!found.uploadUrlExpiresAt || new Date(found.uploadUrlExpiresAt).getTime() < Date.now()) {
      throw new ApiError(422, "VALIDATION_ERROR", "업로드 URL이 만료되었습니다. 다시 발급해 주세요.");
    }
    const problem = validateMediaUpload(found.mimeType, bytes.length);
    if (problem) throw new ApiError(422, "VALIDATION_ERROR", problem);
    found.bytes = bytes.length;
    found.uploadStatus = "uploaded";
    found.updatedAt = iso();
    return found;
  });
  const full = path.join(mediaDir(), asset.storageKey);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  return toPublicMedia(asset);
}

export async function confirmUpload(repo: Repository, userId: string, assetId: string) {
  return repo.transaction((data) => {
    expireUnconfirmedUploads(data);
    const asset = data.mediaAssets.find((item) => item.id === assetId);
    if (!asset) throw new ApiError(404, "NOT_FOUND", "업로드를 찾을 수 없습니다.");
    requireWriter(data, userId, asset.workspaceId);
    if (asset.uploadStatus === "expired") {
      throw new ApiError(422, "VALIDATION_ERROR", "24시간 안에 확인하지 않아 업로드가 만료되었습니다.");
    }
    if (asset.uploadStatus !== "uploaded" && asset.uploadStatus !== "confirmed") {
      throw new ApiError(422, "VALIDATION_ERROR", "파일 업로드가 끝나지 않았습니다.");
    }
    asset.uploadStatus = "confirmed";
    asset.updatedAt = iso();
    return toPublicMedia(asset);
  });
}

export async function listMedia(repo: Repository, userId: string, workspaceId: string, folderId?: string | null) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    expireUnconfirmedUploads(data);
    return data.mediaAssets
      .filter((asset) => asset.workspaceId === workspaceId && asset.uploadStatus === "confirmed")
      .filter((asset) => (folderId ? asset.folderId === folderId : true))
      .map(toPublicMedia);
  });
}

export async function updateMedia(
  repo: Repository,
  userId: string,
  assetId: string,
  patch: { folderId?: string | null; tags?: string[] },
) {
  return repo.transaction((data) => {
    const asset = data.mediaAssets.find((item) => item.id === assetId);
    if (!asset) throw new ApiError(404, "NOT_FOUND", "미디어를 찾을 수 없습니다.");
    requireWriter(data, userId, asset.workspaceId);
    if (patch.folderId) {
      const folder = data.mediaFolders.find((item) => item.id === patch.folderId && item.workspaceId === asset.workspaceId);
      if (!folder) throw new ApiError(422, "VALIDATION_ERROR", "폴더를 찾을 수 없습니다.");
    }
    if (patch.folderId !== undefined) asset.folderId = patch.folderId;
    if (patch.tags) asset.tags = patch.tags.map((tag) => tag.trim()).filter(Boolean);
    asset.updatedAt = iso();
    return toPublicMedia(asset);
  });
}

export async function deleteMedia(repo: Repository, userId: string, assetId: string) {
  const storageKey = await repo.transaction((data) => {
    const asset = data.mediaAssets.find((item) => item.id === assetId);
    if (!asset) throw new ApiError(404, "NOT_FOUND", "미디어를 찾을 수 없습니다.");
    requireWriter(data, userId, asset.workspaceId);
    data.mediaAssets = data.mediaAssets.filter((item) => item.id !== assetId);
    return asset.storageKey;
  });
  const full = path.join(mediaDir(), storageKey);
  if (existsSync(full)) rmSync(full, { force: true });
  return { deleted: true };
}

export async function createFolder(repo: Repository, userId: string, workspaceId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 40) throw new ApiError(422, "VALIDATION_ERROR", "폴더 이름은 1~40자여야 합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    if (data.mediaFolders.some((folder) => folder.workspaceId === workspaceId && folder.name === trimmed)) {
      throw new ApiError(409, "CONFLICT", "같은 이름의 폴더가 있습니다.");
    }
    const folder = { id: uid(), workspaceId, name: trimmed, createdAt: iso(), updatedAt: iso() };
    data.mediaFolders.push(folder);
    return folder;
  });
}

export async function listFolders(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.mediaFolders.filter((folder) => folder.workspaceId === workspaceId);
  });
}

export function readMediaBytes(storageKey: string): Buffer | null {
  const full = path.join(mediaDir(), storageKey);
  if (!existsSync(full)) return null;
  return readFileSync(full);
}
