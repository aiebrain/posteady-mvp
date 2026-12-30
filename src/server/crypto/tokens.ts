import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { ApiError, isApiError } from "@/lib/errors";
import { getEnv } from "@/lib/env";

const DECRYPT_MESSAGE =
  "저장된 연결 토큰을 복호화할 수 없습니다. 암호화 키는 환경 변수에만 두고, 데모 키는 이 프로세스 메모리에만 있습니다. 서버를 다시 시작한 뒤에는 계정을 다시 연결해 주세요.";

const VERSION = 1;

function decodeKey(value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY는 32바이트를 base64로 인코딩한 값이어야 합니다.");
  }
  return key;
}

let devKeyCache: Buffer | null = null;

export function getTokenKey(): Buffer {
  const configured = getEnv().TOKEN_ENCRYPTION_KEY;
  if (configured) return decodeKey(configured);
  if (!devKeyCache) devKeyCache = randomBytes(32);
  return devKeyCache;
}

export function resetDevTokenKeyCache(): void {
  devKeyCache = null;
}

/** AES-256-GCM blob: version(1) | iv(12) | tag(16) | ciphertext. */
export function encryptToken(plaintext: string, key: Buffer = getTokenKey()): Buffer {
  if (key.length !== 32) throw new Error("암호화 키 길이가 올바르지 않습니다.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from([VERSION]), iv, tag, ciphertext]);
}

export function decryptToken(blob: Buffer, key: Buffer = getTokenKey()): string {
  try {
    if (blob.length < 1 + 12 + 16 || key.length !== 32) {
      throw new ApiError(409, "ACCOUNT_TOKEN_EXPIRED", DECRYPT_MESSAGE);
    }
    const iv = blob.subarray(1, 13);
    const tag = blob.subarray(13, 29);
    const ciphertext = blob.subarray(29);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch (error) {
    if (isApiError(error)) throw error;
    throw new ApiError(409, "ACCOUNT_TOKEN_EXPIRED", DECRYPT_MESSAGE);
  }
}

export function encryptTokenB64(plaintext: string, key?: Buffer): string {
  return encryptToken(plaintext, key).toString("base64");
}

export function decryptTokenB64(payload: string, key?: Buffer): string {
  return decryptToken(Buffer.from(payload, "base64"), key);
}
