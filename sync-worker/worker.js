// Cloudflare Worker: cloud copy for the "40 before 40" tracker.
// Stores one JSON blob in KV, gated by a sync key sent as a Bearer token.
// Bindings (see wrangler.toml):
//   - KV namespace binding:  TRACKER
//   - Secret:                SYNC_TOKEN   (set with `wrangler secret put SYNC_TOKEN`)
// No secrets live in this file.

const KEY = "state";
const MAX_BYTES = 200_000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400",
};
const json = (obj, status = 200) =>
  new Response(typeof obj === "string" ? obj : JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!env.SYNC_TOKEN || token !== env.SYNC_TOKEN) return json({ error: "unauthorized" }, 401);

    if (req.method === "GET") {
      const v = await env.TRACKER.get(KEY);
      return json(v || "null");
    }

    if (req.method === "PUT") {
      const body = await req.text();
      if (body.length > MAX_BYTES) return json({ error: "too large" }, 413);
      let parsed;
      try { parsed = JSON.parse(body); } catch { return json({ error: "bad json" }, 400); }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "bad state" }, 400);
      // one snapshot a day of the state as it stood before that day's first change
      const day = KEY + ":" + new Date().toISOString().slice(0, 10);
      if (!(await env.TRACKER.get(day))) {
        const prev = await env.TRACKER.get(KEY);
        if (prev) await env.TRACKER.put(day, prev, { expirationTtl: 60 * 60 * 24 * 90 });
      }
      await env.TRACKER.put(KEY, body);
      return json({ ok: true });
    }

    return json({ error: "method not allowed" }, 405);
  },
};
