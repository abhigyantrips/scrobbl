import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

type EncryptedEnvelope = {
  v: 1;
  iv: string;
  tag: string;
  data: string;
};

function deriveKey(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptJson(value: unknown, secret: string): EncryptedEnvelope {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString("base64url"),
    tag: tag.toString("base64url"),
    data: ciphertext.toString("base64url"),
  };
}

export function decryptJson<T>(
  envelope: unknown,
  secret: string,
): T | null {
  if (!envelope || typeof envelope !== "object") return null;
  const candidate = envelope as Partial<EncryptedEnvelope>;
  if (
    candidate.v !== 1 ||
    typeof candidate.iv !== "string" ||
    typeof candidate.tag !== "string" ||
    typeof candidate.data !== "string"
  ) {
    return null;
  }
  try {
    const key = deriveKey(secret);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(candidate.iv, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(candidate.tag, "base64url"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(candidate.data, "base64url")),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString("utf8")) as T;
  } catch {
    return null;
  }
}
