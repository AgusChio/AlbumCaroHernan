import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { albumValidator } from "./schema";
import { profileFor } from "./profiles";
import { keyOwner, signTicket } from "./ticket";

// The files live in R2. Convex only keeps the guest index.
// Guests can only add photos: there is intentionally no delete/update mutation.

const TICKET_SECONDS = 10 * 60;

async function requireGuest(ctx: MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Tenés que ingresar con Google.");
  const profile = await profileFor(ctx, userId);
  if (!profile) throw new ConvexError("Completá tu nombre y apellido primero.");
  return { userId, profile };
}

function requiredEnv(name: "R2_ORIGIN" | "R2_PUBLIC_URL") {
  const value = process.env[name];
  if (!value) throw new ConvexError("El almacenamiento de fotos no está configurado.");
  return value.replace(/\/$/, "");
}

const MAX_BYTES = 25 * 1024 * 1024;

async function assertImage(ctx: MutationCtx, id: Id<"_storage">) {
  const meta = await ctx.db.system.get(id);
  const ok = meta !== null && (meta.contentType ?? "").startsWith("image/") && meta.size <= MAX_BYTES;
  if (!ok) {
    if (meta) await ctx.storage.delete(id);
    throw new ConvexError("Solo se pueden subir imágenes de hasta 25 MB.");
  }
}

function ownedKey(key: string, userId: string, album: string) {
  const owner = keyOwner(key);
  if (!owner || owner.userId !== userId || owner.album !== album) {
    throw new ConvexError("Esa foto no se pudo registrar.");
  }
}

export const issue = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireGuest(ctx);
    const secret = process.env.UPLOAD_SECRET;
    if (!secret) throw new ConvexError("El almacenamiento de fotos no está configurado.");
    const exp = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
    return {
      ticket: await signTicket(secret, userId, exp),
      uploadUrl: `${requiredEnv("R2_ORIGIN")}/upload`,
    };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireGuest(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const save = mutation({
  args: {
    album: albumValidator,
    key: v.optional(v.string()),
    thumbKey: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    thumbId: v.optional(v.id("_storage")),
    width: v.number(),
    height: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId, profile } = await requireGuest(ctx);
    const base = {
      album: args.album,
      width: Math.max(1, Math.round(args.width)),
      height: Math.max(1, Math.round(args.height)),
      uploaderId: userId,
      uploaderName: `${profile.firstName} ${profile.lastName}`,
    };
    if (args.key) {
      ownedKey(args.key, userId, args.album);
      if (args.thumbKey) ownedKey(args.thumbKey, userId, args.album);
      const reused = await ctx.db
        .query("photos")
        .withIndex("by_key", (q) => q.eq("key", args.key))
        .first();
      if (reused) throw new ConvexError("Esa foto ya fue subida.");
      return await ctx.db.insert("photos", { ...base, key: args.key, thumbKey: args.thumbKey });
    }
    if (!args.storageId) throw new ConvexError("Esa foto no se pudo registrar.");
    const reused = await ctx.db
      .query("photos")
      .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
      .first();
    if (reused) throw new ConvexError("Esa foto ya fue subida.");
    await assertImage(ctx, args.storageId);
    if (args.thumbId) await assertImage(ctx, args.thumbId);
    return await ctx.db.insert("photos", {
      ...base,
      storageId: args.storageId,
      thumbId: args.thumbId,
    });
  },
});

export const list = query({
  args: { album: albumValidator, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { album, paginationOpts }) => {
    const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");
    const result = await ctx.db
      .query("photos")
      .withIndex("by_album", (q) => q.eq("album", album))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(
        result.page.map(async (photo) => {
          const stored = photo.key ? null : photo.storageId ? await ctx.storage.getUrl(photo.storageId) : null;
          const storedThumb = photo.key ? null : photo.thumbId ? await ctx.storage.getUrl(photo.thumbId) : stored;
          return {
            _id: photo._id,
            _creationTime: photo._creationTime,
            width: photo.width,
            height: photo.height,
            uploaderName: photo.uploaderName,
            url: photo.key && base ? `${base}/${photo.key}` : stored,
            thumbUrl: photo.key && base ? `${base}/${photo.thumbKey ?? photo.key}` : storedThumb,
          };
        }),
      ),
    };
  },
});
