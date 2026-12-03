// Scratch test: real handler and real supabase-js, with only network fetch stubbed.
import assert from "node:assert/strict";
import handler from "../api/connect.js";

const VICTIM = "victim-id";
const REAL = "verified-user-id";
let startCalls;
let authMode;
// session_starts stub: rows in the table, and what the next calls do.
let starts;
let startsMode; // "ok" | "selectError" | "selectDown" | "insertError"
let startMode; // "ok" | "502" | "down"
let nextId;

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes("/auth/v1/user")) {
    if (authMode === "down") throw new TypeError("fetch failed");
    if (authMode === "500") return new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
    const auth = new Headers(init.headers).get("authorization");
    if (auth === "Bearer good-token") {
      return Response.json({ id: REAL, aud: "authenticated", email: "x@example.com" });
    }
    return Response.json({ code: 403, msg: "invalid JWT" }, { status: 403 });
  }
  if (u.includes("/rest/v1/session_starts")) {
    const method = (init.method ?? "GET").toUpperCase();
    const params = new URL(u).searchParams;
    if (method === "GET") {
      if (startsMode === "selectDown") throw new TypeError("fetch failed");
      if (startsMode === "selectError") {
        return Response.json({ message: "relation does not exist" }, { status: 500 });
      }
      const uid = params.get("user_id").replace(/^eq\./, "");
      const since = new Date(params.get("created_at").replace(/^gt\./, "")).getTime();
      const rows = starts
        .filter((r) => r.user_id === uid && new Date(r.created_at).getTime() > since)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, Number(params.get("limit") ?? 1000))
        .map(({ id, created_at }) => ({ id, created_at }));
      return Response.json(rows);
    }
    if (method === "POST") {
      if (startsMode === "insertError") {
        return Response.json({ message: "insert failed" }, { status: 500 });
      }
      const row = { id: `row-${nextId++}`, created_at: new Date().toISOString(), ...JSON.parse(init.body) };
      starts.push(row);
      return Response.json({ id: row.id }, { status: 201 });
    }
    if (method === "DELETE") {
      const id = params.get("id").replace(/^eq\./, "");
      starts = starts.filter((r) => r.id !== id);
      return new Response(null, { status: 204 });
    }
  }
  if (u.includes("/start")) {
    if (startMode === "down") throw new TypeError("fetch failed");
    startCalls.push(JSON.parse(init.body));
    if (startMode === "502") return Response.json({ error: "agent unavailable" }, { status: 502 });
    return Response.json({ dailyRoom: "https://x.daily.co/r", dailyToken: "t" });
  }
  throw new Error("unexpected fetch " + u);
};

function run({ method = "POST", authorization, body = {} }) {
  const out = { status: 200, body: undefined };
  const res = {
    status(c) { out.status = c; return this; },
    setHeader() { return this; },
    json(b) { out.body = b; return this; },
    send(b) { out.body = b; return this; },
  };
  const headers = authorization ? { authorization } : {};
  return handler({ method, headers, body }, res).then(() => out);
}

function reset(env = true) {
  startCalls = [];
  authMode = "ok";
  starts = [];
  startsMode = "ok";
  startMode = "ok";
  nextId = 1;
  process.env.PIPECAT_PUBLIC_KEY = "pk";
  process.env.SUPABASE_SECRET_KEY = "secret";
  delete process.env.SESSION_DAILY_CAP;
  delete process.env.SESSION_BURST_CAP;
  if (env) {
    process.env.VITE_SUPABASE_URL = "https://proj.supabase.co";
    process.env.VITE_SUPABASE_ANON_KEY = "anon";
  } else {
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
  }
}

const cases = {
  "missing token -> 401, no session started": async () => {
    reset();
    const r = await run({ body: { user_id: VICTIM } });
    assert.equal(r.status, 401);
    assert.equal(startCalls.length, 0);
  },
  "non-bearer header -> 401": async () => {
    reset();
    const r = await run({ authorization: "Basic abc" });
    assert.equal(r.status, 401);
    assert.equal(startCalls.length, 0);
  },
  "invalid token -> 401, no session started": async () => {
    reset();
    const r = await run({ authorization: "Bearer forged", body: { user_id: VICTIM } });
    assert.equal(r.status, 401);
    assert.equal(startCalls.length, 0);
  },
  "valid token + spoofed user_id -> verified id wins": async () => {
    reset();
    // mode "chat" isn't a real mode. connect.js still forwards the body as-is
    // (so this stays a 200); the bot coerces unknown modes to "friend".
    const r = await run({
      authorization: "Bearer good-token",
      body: { user_id: VICTIM, language: "fr", mode: "chat" },
    });
    assert.equal(r.status, 200);
    assert.equal(startCalls.length, 1);
    assert.equal(startCalls[0].body.user_id, REAL);
    assert.equal(startCalls[0].body.language, "fr");
    assert.ok(!JSON.stringify(startCalls[0]).includes(VICTIM));
  },
  "valid token, no body -> verified id still sent": async () => {
    reset();
    const r = await run({ authorization: "Bearer good-token", body: undefined });
    assert.equal(r.status, 200);
    assert.equal(startCalls[0].body.user_id, REAL);
  },
  "supabase env missing -> 500, no session started": async () => {
    reset(false);
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 500);
    assert.equal(startCalls.length, 0);
  },
  "supabase returns 500 -> no session started": async () => {
    reset();
    authMode = "500";
    const r = await run({ authorization: "Bearer good-token" });
    console.log("    status on auth 500:", r.status);
    assert.equal(startCalls.length, 0);
  },
  "supabase unreachable -> no session started": async () => {
    reset();
    authMode = "down";
    const r = await run({ authorization: "Bearer good-token" });
    console.log("    status on auth unreachable:", r.status);
    assert.equal(startCalls.length, 0);
  },
  "rate limit: records one start with the verified id and validated settings": async () => {
    reset();
    const r = await run({
      authorization: "Bearer good-token",
      body: { user_id: VICTIM, language: "es", mode: "nonsense" },
    });
    assert.equal(r.status, 200);
    assert.equal(starts.length, 1);
    assert.equal(starts[0].user_id, REAL);
    assert.equal(starts[0].language, "es");
    assert.equal(starts[0].mode, null);
  },
  "rate limit: burst cap -> 429 burst_limit, Pipecat not called": async () => {
    reset();
    for (let i = 0; i < 3; i++) {
      starts.push({ id: `old-${i}`, user_id: REAL, created_at: ago(i + 1) });
    }
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 429);
    assert.equal(r.body.error, "burst_limit");
    assert.equal(r.body.message, "Give it a few minutes before starting another conversation.");
    assert.equal(startCalls.length, 0);
    assert.equal(starts.length, 3);
  },
  "rate limit: older than 10 min doesn't count toward burst": async () => {
    reset();
    for (let i = 0; i < 3; i++) {
      starts.push({ id: `old-${i}`, user_id: REAL, created_at: ago(11 + i) });
    }
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
  },
  "rate limit: daily cap -> 429 daily_limit (checked before burst)": async () => {
    reset();
    for (let i = 0; i < 12; i++) {
      starts.push({ id: `old-${i}`, user_id: REAL, created_at: ago(i * 60 + 1) });
    }
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 429);
    assert.equal(r.body.error, "daily_limit");
    assert.equal(r.body.message, "You've hit today's conversation limit. Try again tomorrow.");
    assert.equal(startCalls.length, 0);
  },
  "rate limit: older than 24h doesn't count; other users don't count": async () => {
    reset();
    for (let i = 0; i < 12; i++) {
      starts.push({ id: `old-${i}`, user_id: REAL, created_at: ago(25 * 60 + i) });
      starts.push({ id: `vic-${i}`, user_id: VICTIM, created_at: ago(1) });
    }
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
  },
  "rate limit: caps come from env": async () => {
    reset();
    process.env.SESSION_DAILY_CAP = "0";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 429);
    assert.equal(r.body.error, "daily_limit");
  },
  "rate limit: Pipecat non-2xx -> start row removed": async () => {
    reset();
    startMode = "502";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 502);
    assert.equal(starts.length, 0);
  },
  "rate limit: Pipecat unreachable -> start row removed": async () => {
    reset();
    startMode = "down";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 502);
    assert.equal(starts.length, 0);
  },
  "rate limit: count query errors -> fails open": async () => {
    reset();
    startsMode = "selectError";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
    assert.equal(startCalls.length, 1);
  },
  "rate limit: count query unreachable -> fails open": async () => {
    reset();
    startsMode = "selectDown";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
    assert.equal(startCalls.length, 1);
  },
  "rate limit: insert fails -> still starts": async () => {
    reset();
    startsMode = "insertError";
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
    assert.equal(startCalls.length, 1);
  },
  "rate limit: no secret key -> limiter off, still starts": async () => {
    reset();
    delete process.env.SUPABASE_SECRET_KEY;
    const r = await run({ authorization: "Bearer good-token" });
    assert.equal(r.status, 200);
    assert.equal(starts.length, 0);
  },
};

function ago(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

let failed = 0;
for (const [name, fn] of Object.entries(cases)) {
  try {
    await fn();
    console.log("PASS", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, "\n    ", e.message);
  }
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
