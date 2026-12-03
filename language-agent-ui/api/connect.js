import { createClient } from "@supabase/supabase-js";

const DAY_MS = 24 * 60 * 60 * 1000;
const BURST_MS = 10 * 60 * 1000;

// Only these are recorded in session_starts; anything else is stored as null.
// The request body is still forwarded to the bot unchanged, as before.
const LANGUAGES = new Set(["en", "fr", "es"]);
const MODES = new Set(["friend", "teacher"]);

function capFromEnv(name, fallback) {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Has this user hit a cap? Returns the 429 body if so, null otherwise.
 * Returns null on any lookup failure: a broken limiter must not take the
 * product down.
 */
async function checkLimits(admin, userId) {
  const dailyCap = capFromEnv("SESSION_DAILY_CAP", 12);
  const burstCap = capFromEnv("SESSION_BURST_CAP", 3);
  const now = Date.now();

  const { data: rows, error } = await admin
    .from("session_starts")
    .select("id, created_at")
    .eq("user_id", userId)
    .gt("created_at", new Date(now - DAY_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) {
    console.error("Rate limit lookup failed; allowing session:", error);
    return null;
  }

  const daily = rows.length;
  const burst = rows.filter(
    (r) => now - new Date(r.created_at).getTime() < BURST_MS,
  ).length;

  if (daily >= dailyCap) {
    return {
      error: "daily_limit",
      message: "You've hit today's conversation limit. Try again tomorrow.",
    };
  }
  if (burst >= burstCap) {
    return {
      error: "burst_limit",
      message: "Give it a few minutes before starting another conversation.",
    };
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only" });
  }

  const key = process.env.PIPECAT_PUBLIC_KEY;
  const agent = process.env.PIPECAT_AGENT_NAME ?? "fika";
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
  // Server-only: no VITE_ prefix, so it is never bundled into the client.
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!key) {
    return res.status(500).json({ error: "PIPECAT_PUBLIC_KEY is not set" });
  }
  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: "Supabase env vars are not set" });
  }

  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) {
    return res.status(401).json({ error: "Missing access token" });
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: "Invalid or expired access token" });
    }
    // The only identity used from here on. Never read one from the body.
    const userId = data.user.id;

    // Rate limit. Fails open: on any limiter error the session goes through.
    let admin = null;
    let startRowId = null;
    if (!supabaseSecretKey) {
      console.error("SUPABASE_SECRET_KEY is not set; rate limiting is off.");
    } else {
      admin = createClient(supabaseUrl, supabaseSecretKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      let limited = null;
      try {
        limited = await checkLimits(admin, userId);
      } catch (err) {
        console.error("Rate limit lookup threw; allowing session:", err);
      }
      if (limited) {
        return res.status(429).json(limited);
      }

      const body = req.body ?? {};
      try {
        const { data: row, error: insertError } = await admin
          .from("session_starts")
          .insert({
            user_id: userId,
            language: LANGUAGES.has(body.language) ? body.language : null,
            mode: MODES.has(body.mode) ? body.mode : null,
          })
          .select("id")
          .single();
        if (insertError) throw insertError;
        startRowId = row.id;
      } catch (err) {
        console.error("Couldn't record session start; allowing session:", err);
      }
    }

    // A start that never happened mustn't count against the user.
    const forgetStart = async () => {
      if (!admin || !startRowId) return;
      const { error: deleteError } = await admin
        .from("session_starts")
        .delete()
        .eq("id", startRowId);
      if (deleteError) {
        console.error("Couldn't remove failed session start:", deleteError);
      }
    };

    let upstream;
    try {
      upstream = await fetch(
        `https://api.pipecat.daily.co/v1/public/${agent}/start`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            createDailyRoom: true,
            // The bot reads recaps with a key that bypasses RLS, using this id.
            // It must come from the verified token, never from the request, so
            // it goes last to overwrite anything the client sent.
            body: { ...req.body, user_id: userId },
          }),
        },
      );
    } catch (err) {
      await forgetStart();
      throw err;
    }

    const text = await upstream.text();
    if (!upstream.ok) await forgetStart();
    res.status(upstream.status);
    res.setHeader("Content-Type", "application/json");
    return res.send(text);
  } catch (err) {
    return res.status(502).json({ error: String(err) });
  }
}
