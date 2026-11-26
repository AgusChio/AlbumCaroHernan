const text = new TextEncoder();

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const KEY_RE =
  /^(civil|misa|fiesta)\/([A-Za-z0-9]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(-t)?\.(jpg|png|webp|gif)$/;

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string) {
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(secret: string, payload: string) {
  const key = await crypto.subtle.importKey("raw", text.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, text.encode(payload));
  return bytesToBase64Url(new Uint8Array(signature));
}

export function extensionFor(contentType: string) {
  return EXTENSIONS[contentType.split(";")[0].trim().toLowerCase()] ?? null;
}

export function photoKey(album: string, userId: string, id: string, extension: string, thumb: boolean) {
  return `${album}/${userId}/${id}${thumb ? "-t" : ""}.${extension}`;
}

export function keyOwner(key: string) {
  const match = KEY_RE.exec(key);
  if (!match) return null;
  return { album: match[1], userId: match[2] };
}

/** Short-lived proof that this guest may upload. The R2 worker checks it. */
export async function signTicket(secret: string, userId: string, exp: number) {
  const payload = bytesToBase64Url(text.encode(JSON.stringify({ sub: userId, exp })));
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function verifyTicket(secret: string, ticket: string, now = Date.now()) {
  const parts = ticket.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = await hmac(secret, payload);
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const body = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as { sub?: unknown; exp?: unknown };
    if (typeof body.sub !== "string" || typeof body.exp !== "number" || body.exp * 1000 < now) return null;
    return body.sub;
  } catch {
    return null;
  }
}
