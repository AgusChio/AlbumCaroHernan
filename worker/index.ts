import { extensionFor, keyOwner, photoKey, verifyTicket } from "../convex/ticket";

interface R2Object {
  body: ReadableStream;
  writeHttpMetadata(headers: Headers): void;
}

interface Env {
  PHOTOS: {
    put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    get(key: string): Promise<R2Object | null>;
  };
  UPLOAD_SECRET: string;
}

const ALBUMS = new Set(["civil", "misa", "fiesta"]);
const MAX_BYTES = 25 * 1024 * 1024;

function headers(extra?: HeadersInit) {
  const result = new Headers(extra);
  result.set("access-control-allow-origin", "*");
  result.set("access-control-allow-headers", "content-type, x-ticket, x-album, x-variant");
  result.set("access-control-allow-methods", "GET, POST, OPTIONS");
  result.set("access-control-max-age", "86400");
  return result;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: headers({ "content-type": "application/json; charset=utf-8" }),
  });
}

async function upload(request: Request, env: Env) {
  if (!env.UPLOAD_SECRET) return json({ error: "El almacenamiento de fotos no está configurado." }, 500);
  const ticket = request.headers.get("x-ticket") ?? "";
  const userId = await verifyTicket(env.UPLOAD_SECRET, ticket);
  if (!userId) return json({ error: "Volvé a ingresar con Google." }, 401);
  const album = request.headers.get("x-album") ?? "";
  if (!ALBUMS.has(album)) return json({ error: "Elegí un álbum." }, 400);
  const contentType = request.headers.get("content-type") ?? "";
  const extension = extensionFor(contentType);
  if (!extension) return json({ error: "Solo se pueden subir imágenes." }, 415);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return json({ error: "Solo se pueden subir imágenes de hasta 25 MB." }, 413);
  }
  const key = photoKey(album, userId, crypto.randomUUID(), extension, request.headers.get("x-variant") === "thumb");
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: contentType.split(";")[0].trim() } });
  return json({ key });
}

async function read(url: URL, env: Env) {
  const key = decodeURIComponent(url.pathname.slice("/p/".length));
  if (!keyOwner(key)) return json({ error: "No encontrado." }, 404);
  const object = await env.PHOTOS.get(key);
  if (!object) return json({ error: "No encontrado." }, 404);
  const responseHeaders = headers({ "cache-control": "public, max-age=31536000, immutable" });
  object.writeHttpMetadata(responseHeaders);
  return new Response(object.body, { headers: responseHeaders });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/upload") return upload(request, env);
    if (request.method === "GET" && url.pathname.startsWith("/p/")) return read(url, env);
    return json({ error: "No encontrado." }, 404);
  },
};
