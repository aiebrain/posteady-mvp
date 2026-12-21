import { randomBytes } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { deleteBlob, getBlob, putBlob } from "@/server/blobs";
import { exportDevTokenKey, getTokenKey, rememberDevTokenKey, resetDevTokenKeyCache } from "@/server/crypto/tokens";
import { loadDocument, saveDocument } from "@/server/repository/db";
import { emptyData } from "@/server/repository/types";

describe("demo database store", () => {
  afterEach(() => {
    resetDevTokenKeyCache();
  });

  it("keeps the workspace document and demo token key across a reload", async () => {
    const encoded = randomBytes(32).toString("base64");
    rememberDevTokenKey(encoded);
    const data = emptyData();
    data.organizations.push({
      id: "org-keep",
      name: "보존되는 조직",
      ownerUserId: "user-keep",
      purpose: "create_and_publish",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await saveDocument(data);
    expect(exportDevTokenKey()).toBe(encoded);

    resetDevTokenKeyCache();
    const loaded = await loadDocument();
    expect(loaded.organizations.find((org) => org.id === "org-keep")?.name).toBe("보존되는 조직");
    expect(loaded.users).toEqual([]);
    expect(getTokenKey().toString("base64")).toBe(encoded);
  });

  it("stores upload bytes in the database", async () => {
    const key = `media/test-${Date.now()}`;
    const bytes = Buffer.from("demo-bytes");
    await putBlob(key, bytes);
    expect(await getBlob(key)).toEqual(bytes);
    await deleteBlob(key);
    expect(await getBlob(key)).toBeNull();
  });
});