import { createHmac, timingSafeEqual } from "node:crypto";
import { RequestError } from "./campaign-errors.mjs";

// Manual setup keys use 20 random bytes (32 Base32 characters, no padding).
export function base32(secret) {
  const bits = [...secret].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return bits
    .match(/.{5}/g)
    .map((group) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(group, 2)])
    .join("");
}

// RFC 6238, SHA-1, 30 seconds, six digits. Never accept the same counter twice.
export function totp(secret, counter) {
  const moving = Buffer.alloc(8);
  moving.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(moving).digest();
  const number = mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff;
  return String(number % 1000000).padStart(6, "0");
}

export function checkFactor(db, id, otp, setup = false) {
  const row = db.prepare("SELECT * FROM authenticators WHERE user_id=?").get(id);
  if (!setup && !row?.enabled) return;
  if (setup && (!row || row.enabled || row.expires <= Date.now()))
    throw new RequestError(409, "Start authenticator setup again.");
  const now = Math.floor(Date.now() / 30000);
  if (typeof otp === "string" && /^\d{6}$/.test(otp)) {
    for (const step of [now, now - 1, now + 1]) {
      if (
        step > row.counter &&
        timingSafeEqual(Buffer.from(otp), Buffer.from(totp(row.secret, step)))
      ) {
        const used = db
          .prepare(
            "UPDATE authenticators SET counter=?,enabled=1 WHERE user_id=? AND counter<? AND secret=?",
          )
          .run(step, id, step, row.secret);
        if (used.changes) return;
      }
    }
  }
  throw new RequestError(401, "Enter a fresh six-digit authenticator code.");
}
