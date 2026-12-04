import { randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

// Password hashing (ARCHITECTURE.md §10.6, D18; ticket 21). Pure apart from
// node:crypto: no database, no Next.js, no new dependency.
//
// scrypt with a random 16-byte salt per password. The stored string records
// the algorithm and its parameters next to the salt and hash:
//
//   scrypt$ln=17,r=8,p=1$<salt, base64url>$<hash, base64url>
//
// so the parameters can be raised later without breaking existing hashes:
// verifyPassword() always uses the parameters stored with the hash.

// The length rules (12–128 characters) are checked by validateSignUp in
// lib/validation.ts, before a password is hashed.

export interface ScryptParams {
  /** log2 of the CPU/memory cost N. */
  ln: number;
  /** Block size. */
  r: number;
  /** Parallelisation. */
  p: number;
}

/**
 * The parameters for new hashes: OWASP's minimum for scrypt (N = 2^17, r = 8,
 * p = 1), which takes about 128 MiB and a few hundred milliseconds per hash.
 */
export const DEFAULT_SCRYPT_PARAMS: Readonly<ScryptParams> = Object.freeze({ ln: 17, r: 8, p: 1 });

const SALT_BYTES = 16;
const KEY_BYTES = 32;

// Bounds on parameters read back from a stored hash. They come from our own
// database, but a corrupted or hand-edited value must not make a sign-in
// allocate gigabytes or spin for minutes.
const MAX_LN = 20;
const MAX_R = 16;
const MAX_P = 4;

const FORMAT = /^scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9_-]{16,})\$([A-Za-z0-9_-]{16,})$/;

function derive(password: string, salt: Buffer, params: ScryptParams, length: number): Promise<Buffer> {
  const N = 2 ** params.ln;
  const options: ScryptOptions = {
    N,
    r: params.r,
    p: params.p,
    // scrypt needs about 128 * N * r bytes; the default limit is 32 MiB.
    maxmem: 128 * N * params.r * 2,
  };
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFC"), salt, length, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** Hashes a password with a new random salt. The result is safe to store. */
export async function hashPassword(password: string, params: ScryptParams = DEFAULT_SCRYPT_PARAMS): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, params, KEY_BYTES);
  return `scrypt$ln=${params.ln},r=${params.r},p=${params.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

interface ParsedHash {
  params: ScryptParams;
  salt: Buffer;
  key: Buffer;
}

/** Reads a stored hash, or returns null if it is not one this module wrote. */
export function parsePasswordHash(stored: string): ParsedHash | null {
  const match = FORMAT.exec(stored);
  if (!match) return null;
  const [ln, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (ln < 1 || ln > MAX_LN || r < 1 || r > MAX_R || p < 1 || p > MAX_P) return null;
  const salt = Buffer.from(match[4]!, "base64url");
  const key = Buffer.from(match[5]!, "base64url");
  if (salt.length < SALT_BYTES || key.length < 16) return null;
  return { params: { ln, r, p }, salt, key };
}

/**
 * Whether `password` matches `stored`. Compares in constant time
 * (timingSafeEqual). A stored value this module cannot read never matches.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;
  const key = await derive(password, parsed.salt, parsed.params, parsed.key.length);
  return timingSafeEqual(key, parsed.key);
}

let dummy: Promise<string> | undefined;

/**
 * A hash of a random password that nobody knows, made once per process. A
 * sign-in for an unknown email is checked against it, so it takes about as
 * long as a wrong password for a real account (§10.6).
 */
export function dummyPasswordHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(32).toString("base64url"));
  return dummy;
}

/**
 * Lower-case letters and digits that are hard to confuse when copied by
 * hand: none of 0/o, 1/i/l, 2/z, 5/s or 8/b. 25 characters.
 */
export const TEMPORARY_PASSWORD_ALPHABET = "acdefghjkmnpqrtuvwxy34679";

/**
 * A one-time temporary password for an administrator's password reset
 * (ARCHITECTURE.md §10.6; ticket 22): four groups of five characters, such as
 * `k7mqa-xe3vr-9tdwp-hc4nj` (23 characters, about 93 bits of randomness). Each character is
 * drawn without bias (randomInt). It meets the 12–128 character rule, and the
 * user must replace it at their next sign-in.
 */
export function generateTemporaryPassword(): string {
  const groups: string[] = [];
  for (let g = 0; g < 4; g += 1) {
    let group = "";
    for (let c = 0; c < 5; c += 1) group += TEMPORARY_PASSWORD_ALPHABET[randomInt(TEMPORARY_PASSWORD_ALPHABET.length)];
    groups.push(group);
  }
  return groups.join("-");
}
