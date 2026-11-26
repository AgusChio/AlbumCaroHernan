import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";

export const albumValidator = v.union(v.literal("civil"), v.literal("misa"), v.literal("fiesta"));

export default defineSchema({
  ...authTables,

  profiles: defineTable({
    userId: v.id("users"),
    firstName: v.string(),
    lastName: v.string(),
  }).index("by_user", ["userId"]),

  photos: defineTable({
    album: albumValidator,
    key: v.optional(v.string()),
    thumbKey: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    thumbId: v.optional(v.id("_storage")),
    width: v.number(),
    height: v.number(),
    uploaderId: v.id("users"),
    uploaderName: v.string(),
  })
    .index("by_album", ["album"])
    .index("by_key", ["key"])
    .index("by_storage", ["storageId"]),
});
