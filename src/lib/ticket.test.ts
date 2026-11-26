import { describe, expect, it } from "vitest";
import { keyOwner, photoKey, signTicket, verifyTicket } from "../../convex/ticket";

const FUTURE = 4_000_000_000;
const NOW = 1_700_000_000_000;

describe("upload ticket", () => {
  it("devuelve el invitado que firmó", async () => {
    const ticket = await signTicket("secret", "user1", FUTURE);
    expect(await verifyTicket("secret", ticket, NOW)).toBe("user1");
  });

  it("rechaza otra clave y un ticket vencido", async () => {
    const ticket = await signTicket("secret", "user1", FUTURE);
    expect(await verifyTicket("otra", ticket, NOW)).toBeNull();
    const expired = await signTicket("secret", "user1", 10);
    expect(await verifyTicket("secret", expired, 20_000)).toBeNull();
  });

  it("solo acepta la clave del invitado en su álbum", () => {
    const key = photoKey("fiesta", "user1", "11111111-1111-1111-1111-111111111111", "jpg", true);
    expect(keyOwner(key)).toEqual({ album: "fiesta", userId: "user1" });
    expect(keyOwner(key.replace("user1", "user2"))?.userId).toBe("user2");
    expect(keyOwner(`../${key}`)).toBeNull();
  });
});
