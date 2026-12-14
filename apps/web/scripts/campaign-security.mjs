import { isIP } from "node:net";
import { randomBytes } from "node:crypto";
import { RequestError } from "./campaign-errors.mjs";

export function securityHeaders(response, secure) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (secure) response.setHeader("Strict-Transport-Security", "max-age=31536000");
}

export function checkStructure(root) {
  let remaining = 12000;
  function visit(value, depth) {
    if (--remaining < 0 || depth > 24) throw new RequestError(413, "Document is too complex.");
    if (typeof value === "string" && value.length > 16384)
      throw new RequestError(413, "Text field is too long.");
    if (!value || typeof value !== "object") return;
    const keys = Object.keys(value);
    if (keys.length > 512) throw new RequestError(413, "Collection is too large.");
    for (const key of keys) {
      if (key.length > 256 || ["__proto__", "prototype", "constructor"].includes(key))
        throw new RequestError(400, "Invalid field name.");
      visit(value[key], depth + 1);
    }
  }
  visit(root, 0);
}

export function clientAddress(request, proxy) {
  const peer = request.socket.remoteAddress?.replace(/^::ffff:/, "");
  if (!proxy) return peer;
  if (peer === "127.0.0.1" || peer === "::1") return peer;
  if (peer !== proxy) throw new RequestError(403, "Reverse proxy required.");
  // The immediate trusted proxy must append the connecting client or overwrite the header.
  const forwarded = request.headers["x-forwarded-for"]?.split(",").at(-1)?.trim();
  return forwarded && isIP(forwarded) ? forwarded : peer;
}

// Bounded, per-process fixed windows. A full table refuses new keys until entries expire.
export function trafficLimits(clock = Date.now) {
  const windows = new Map();
  const streams = new Map();
  let total = 0;
  let sweep = 0;
  function count(key, limit, period = 60000) {
    const now = clock();
    if (now >= sweep) {
      for (const [id, entry] of windows) if (entry.end <= now) windows.delete(id);
      sweep = now + 10000;
    }
    let entry = windows.get(key);
    if (!entry || entry.end <= now) {
      if (windows.size >= 10000) throw new RequestError(429, "Server busy. Try again shortly.");
      entry = { end: now + period, used: 0 };
      windows.set(key, entry);
    }
    if (++entry.used > limit) {
      const error = new RequestError(429, "Too many requests. Try again later.");
      error.retryAfter = Math.ceil((entry.end - now) / 1000);
      throw error;
    }
  }
  return {
    count,
    login(name) {
      if (typeof name !== "string" || name.length > 80) return;
      const key = "login:" + name.trim().toLowerCase();
      count(key, 10, 300000);
      const entry = windows.get(key);
      if (entry.used > 4 && entry.next > clock()) {
        entry.used--;
        const error = new RequestError(429, "Wait before trying again.");
        error.retryAfter = Math.ceil((entry.next - clock()) / 1000);
        throw error;
      }
      if (entry.used >= 4) entry.next = clock() + Math.min(60000, 1000 * 2 ** (entry.used - 4));
      return () => windows.delete(key);
    },
    stream(response, user) {
      const key = "streams:" + user;
      // Live connections don't expire with the request windows.
      const active = streams.get(key) ?? 0;
      if (active >= 24 || total >= 256) throw new RequestError(429, "Too many live connections.");
      streams.set(key, active + 1);
      total++;
      response.once("close", () => {
        const left = streams.get(key) - 1;
        if (left) streams.set(key, left);
        else streams.delete(key);
        total--;
      });
    },
  };
}

export function logSecurity(event, fields) {
  console.error(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
}

export function auditRequest(request, response, path, ip) {
  const action =
    /^\/api\/(login|passkeys\/login|register|reset-password|logout|security(?:\/passkeys\/(?:options|register|remove))?|join|admin\/(?:invite|accounts\/[\w-]+\/(?:delete|reset))|campaigns\/[\w-]+\/(?:members\/[\w-]+|invite|delete))$/.exec(
      path,
    )?.[1];
  response.once("finish", () => {
    if (
      (action && request.method === "POST") ||
      response.statusCode === 429 ||
      response.statusCode === 403
    )
      logSecurity(action ?? "denied", { ip, actor: response.viewer, status: response.statusCode });
  });
}

// Only applied to the immutable HTML export. Never apply this to user-supplied markup.
export function secureExport(html, response) {
  const nonce = randomBytes(24).toString("base64");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'nonce-" +
      nonce +
      "'",
  );
  return html.replaceAll("<script>", '<script nonce="' + nonce + '">');
}
