import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

type ScryptOpts = { N: number; r: number; p: number; maxmem: number };
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: ScryptOpts) => Promise<Buffer>;

/** scrypt cost N=2^15, r=8, p=1 (~32 MiB per hash), within OWASP's recommended range. */
const SCRYPT = { N: 1 << 15, r: 8, p: 1 };
const scryptOpts = (N: number, r: number, p: number): ScryptOpts => ({ N, r, p, maxmem: 256 * N * r });

let warnedShortSecret = false;

/**
 * APP_SECRET encrypts stored tokens and signs tickets. Changing its minimum length must never lock
 * an existing install out of its own data, so short-but-usable secrets only produce a warning.
 */
export function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) throw new Error("APP_SECRET must be set (at least 32 random characters recommended).");
  if (s.length < 32 && !warnedShortSecret) {
    warnedShortSecret = true;
    console.warn("[security] APP_SECRET is shorter than 32 characters. Generate a longer one with `openssl rand -base64 48`.");
  }
  return s;
}

function key(): Buffer {
  return createHash("sha256").update(`token-encryption:${appSecret()}`).digest();
}

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p } = SCRYPT;
  const hash = await scryptAsync(password.normalize("NFKC"), salt, 64, scryptOpts(N, r, p));
  return ["scrypt2", N, r, p, salt.toString("base64"), hash.toString("base64")].join("$");
}

let dummyHash: Promise<string> | null = null;
/** Hash of a random password. Verifying against it costs the same time as a real check, hiding which emails exist. */
export function dummyPasswordHash() {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  let N = 1 << 14;
  let r = 8;
  let p = 1;
  let saltB64: string;
  let hashB64: string;
  if (parts[0] === "scrypt2" && parts.length === 6) {
    [N, r, p] = parts.slice(1, 4).map(Number);
    [saltB64, hashB64] = parts.slice(4);
  } else if (parts[0] === "scrypt" && parts.length === 3) {
    [saltB64, hashB64] = parts.slice(1); // legacy format (Node defaults)
  } else {
    return false;
  }
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(
    password.normalize("NFKC"),
    Buffer.from(saltB64, "base64"),
    expected.length,
    scryptOpts(N, r, p),
  );
  return timingSafeEqual(expected, actual);
}

/** True when a stored hash uses weaker parameters than the current ones. */
export function needsRehash(stored: string) {
  return !stored.startsWith(["scrypt2", SCRYPT.N, SCRYPT.r, SCRYPT.p, ""].join("$"));
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
