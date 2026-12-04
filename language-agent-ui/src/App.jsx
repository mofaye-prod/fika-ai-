import { useEffect, useRef, useState, useCallback } from "react";
import { SHOW_TEACHER } from "./flags";
import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";
import "./fika.css";
import { supabase, signInWithGoogle, signOut } from "./supabase";
import Onboarding from "./Onboarding";
import Profile from "./Profile";
import { DailyTransport } from "@pipecat-ai/daily-transport";

// Point these at your running bot.py server. Update once you deploy
// instead of running locally.
const BOT_URL = (
  import.meta.env.VITE_BOT_URL ?? "http://localhost:7860"
).replace(/\/$/, "");

const SERVER_URL = `${BOT_URL}/api/offer`;
const LANGUAGE_ENDPOINT = `${BOT_URL}/set-language`;
const PERSONA_ENDPOINT = `${BOT_URL}/set-persona`;
const MODE_ENDPOINT = `${BOT_URL}/set-mode`;
const SETTINGS_ENDPOINT = `${BOT_URL}/session-settings`;
const USER_ENDPOINT = `${BOT_URL}/set-user`;

// In production we start a session through our own /api/connect, which holds
// the Pipecat Cloud key. Locally we talk to the bot on localhost directly.
const CONNECT_URL =
  import.meta.env.VITE_CONNECT_URL ??
  (import.meta.env.PROD ? "/api/connect" : null);
const USE_CLOUD = Boolean(CONNECT_URL);

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
];

const MODES = [
  { id: "friend", label: "Friend" },
  { id: "teacher", label: "Teacher" },
];

// name shown per language + gender, matching PERSONA_CONFIG in bot.py
const PERSONA_NAMES = {
  en: { female: "Maya", male: "Theo" },
  fr: { female: "Margot", male: "Philippe" },
  es: { female: "Lucía", male: "Iker" },
};

// one line of character, shown under the name before a session starts
const PERSONA_BLURBS = {
  Margot: "Lyon. Talks fast, will ask about your weekend.",
  Philippe: "Marseille. Dry sense of humor, opinions about football.",
  Maya: "Chicago. Curious, will follow a tangent anywhere.",
  Theo: "Manchester. Easy-going, talks about music and food.",
  "Lucía": "Mexico City. Warm, teases you, tells you about her week.",
  Iker: "Madrid by way of Bilbao. Dry humor, will argue with you.",
};

const STATUS_TEXT = {
  idle: "Ready when you are",
  connecting: "Connecting…",
  connected: "Connected",
  disconnecting: "Ending…",
};

/** ?demo=board fills the panels with sample content. */
function isDemo() {
  return new URLSearchParams(window.location.search).get("demo") === "board";
}

/** Greeting line in the header: "Tuesday evening". */
function whenItIs() {
  const now = new Date();
  const day = now.toLocaleDateString(undefined, { weekday: "long" });
  const h = now.getHours();
  const part = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
  return `${day} ${part}`;
}

/**
 * The speaker mark: a small framed line portrait, one per voice.
 * Drawn at 28x34 and scaled by the `size` prop.
 */
function SpeakerMark({ name, size = 32, className = "" }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 0.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };
  const shoulders = "M6 33c0-4.8 3.4-7.6 8-7.6s8 2.8 8 7.6";
  const head =
    "M9.4 15.6c0-4.2 2-6.8 4.6-6.8s4.6 2.6 4.6 6.8c0 4.6-2 7.6-4.6 7.6s-4.6-3-4.6-7.6z";
  const eyes = "M11.4 15.4h1.2M15.4 15.4h1.2";

  const hair = {
    Margot:
      "M8.8 15c-.8-6 2.2-9.6 5.2-9.6s6 3.6 5.2 9.6c-1-2.8-1.6-4-2.4-4.6-1.6.8-4 .8-5.6 0-.8.6-1.4 1.8-2.4 4.6z",
    Philippe:
      "M8.8 12.2c.7-4 3-6.2 5.2-6.2s4.5 2.2 5.2 6.2c-1.4-1.6-3.1-2.4-5.2-2.4-1.3 1-3.2 1.8-5.2 2.4z",
    Maya: "M8.6 15c-.6-3.6.6-6.4 2.2-7.6 1 .8 2.2 1.2 3.2 1.2s2.2-.4 3.2-1.2c1.6 1.2 2.8 4 2.2 7.6-.7-2.6-1.2-3.8-2-4.4-1.6.9-5.2.9-6.8 0-.8.6-1.3 1.8-2 4.4z",
    Theo: "M9.2 11.4c.9-3 2.6-4.6 4.8-4.6s3.9 1.6 4.8 4.6c-1.5-1-3-1.4-4.8-1.4s-3.3.4-4.8 1.4z",
  }[name];

  return (
    <svg
      className={`mark ${className}`}
      width={size}
      height={(size * 34) / 28}
      viewBox="0 0 28 34"
      role="img"
      aria-label={name}
    >
      <rect
        x="0.6"
        y="0.6"
        width="26.8"
        height="32.8"
        className="mark-frame"
        stroke="currentColor"
        strokeWidth="0.9"
      />
      {name === "Maya" && <circle cx="14" cy="4.6" r="2" fill="currentColor" />}
      <path d={hair} fill="currentColor" />
      <g {...common}>
        <path d={shoulders} />
        <path d={head} />
      </g>
      <g className="eyes" {...common}>
        <path d={eyes} />
      </g>
      <g {...common}>
        {name === "Philippe" ? (
          <>
            <path d="M12.4 19.4h3.2" />
            <path d="M9.8 20.2c.9 3.2 7.5 3.2 8.4 0" />
          </>
        ) : name === "Maya" ? (
          <path d="M11.8 19.2c1.4 1.5 3 1.5 4.4 0" />
        ) : (
          <path d="M12.2 19.4c1.2.9 2.4.9 3.6 0" />
        )}
      </g>
      {name === "Margot" && <circle cx="18.9" cy="17.6" r="0.85" fill="currentColor" />}
      {name === "Theo" && (
        <g fill="currentColor">
          <circle cx="10.6" cy="17.8" r="0.5" />
          <circle cx="11.7" cy="18.8" r="0.5" />
          <circle cx="17.4" cy="17.8" r="0.5" />
          <circle cx="16.3" cy="18.8" r="0.5" />
        </g>
      )}
    </svg>
  );
}


/* ---------------------------------------------------------------
 * The session board.
 *
 * Entries arrive from the teacher as they write, before they speak
 * about them. Four kinds cover what a language tutor actually puts
 * on a board:
 *
 *   { kind: "phrase",     text, gloss }
 *   { kind: "correction", wrong, right, aside }
 *   { kind: "table",      title, rows: [[left, right], ...] }
 *   { kind: "list",       title, items: [..] }
 *
 * `aside` and `gloss` render as Margot's handwriting.
 * ------------------------------------------------------------- */

const DEMO_BOARD = [
  { id: 1, kind: "phrase", text: "aller au marché", gloss: "to go to the market" },
  {
    id: 2,
    kind: "correction",
    wrong: "J'ai allé au marché",
    right: "Je suis allé au marché",
    aside: "aller → toujours être",
  },
  {
    id: 3,
    kind: "table",
    title: "Aller — passé composé",
    rows: [
      ["je", "suis allé(e)"],
      ["tu", "es allé(e)"],
      ["il / elle", "est allé / allée"],
      ["nous", "sommes allé(e)s"],
    ],
  },
  {
    id: 4,
    kind: "list",
    title: "Others that take être",
    items: ["venir", "partir", "rester", "arriver", "entrer", "monter"],
  },
];

/** A single thing written on the board. */
function BoardEntry({ entry, isLatest, index }) {
  // a fraction of a degree, alternating, so entries read as written
  const tilt = (index % 2 === 0 ? -1 : 1) * (0.15 + (index % 3) * 0.05);

  return (
    <div
      className={`entry ${isLatest ? "latest" : ""}`}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      {isLatest && (
        <div className="entry-flag">
          <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
            <path
              d="M1 6h21M17 2l5 4-5 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="micro">Just now</span>
        </div>
      )}

      {entry.kind === "phrase" && (
        <>
          <div className="micro">Phrase</div>
          <div className="entry-line">{entry.text}</div>
          {entry.gloss && <div className="hand">{entry.gloss}</div>}
        </>
      )}

      {entry.kind === "correction" && (
        <>
          <div className="micro">Your sentence</div>
          <div className="wrong-row">
            <span className="struck">{entry.wrong}</span>
          </div>
          <div className="entry-line circled">
            <span className="circled-text">
              {entry.right}
              <svg
                className="circle"
                viewBox="0 0 100 40"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M4 20C4 9 24 3 50 3s46 6 46 17-19 17-46 17S4 31 4 20z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </span>
          </div>
          {entry.aside && <div className="hand">{entry.aside}</div>}
        </>
      )}

      {entry.kind === "table" && (
        <>
          <div className="micro">{entry.title}</div>
          <div className="entry-table">
            {entry.rows.map(([left, right], i) => (
              <div className="table-row" key={i}>
                <span className="table-key">{left}</span>
                <span>{right}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {entry.kind === "list" && (
        <>
          <div className="micro">{entry.title}</div>
          <div className="entry-list">{entry.items.join(" · ")}</div>
        </>
      )}
    </div>
  );
}

/** The ruled page the entries live on. */
// Within this many px of the bottom counts as "reading the latest".
const BOARD_PIN_SLACK = 24;

function Board({ entries, subject }) {
  const endRef = useRef(null);
  const pageRef = useRef(null);
  // Following the newest entry. Cleared when the user scrolls up.
  const pinnedRef = useRef(true);
  // True while our own smooth scroll is moving the page, so its scroll
  // events aren't mistaken for the user scrolling away.
  const autoRef = useRef(false);
  const [hasNew, setHasNew] = useState(false);

  const atBottom = (el) =>
    el.scrollHeight - el.scrollTop - el.clientHeight < BOARD_PIN_SLACK;

  const scrollToEnd = useCallback(() => {
    const el = pageRef.current;
    if (!el) return;
    pinnedRef.current = true;
    autoRef.current = true;
    setHasNew(false);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    const el = pageRef.current;
    if (!el || entries.length === 0) return;
    // When the page itself doesn't scroll (desktop, where the board grows
    // with the page), keep the old behaviour: bring the end into view.
    // The slack absorbs the few px the entries' tilt adds to scrollHeight.
    if (el.scrollHeight - el.clientHeight < BOARD_PIN_SLACK) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      return;
    }
    if (pinnedRef.current) scrollToEnd();
    else setHasNew(true);
  }, [entries.length, scrollToEnd]);

  const onScroll = () => {
    const el = pageRef.current;
    if (atBottom(el)) {
      pinnedRef.current = true;
      autoRef.current = false;
      setHasNew(false);
    } else if (!autoRef.current) {
      pinnedRef.current = false;
    }
  };

  // Any direct input means the user is steering, even mid auto-scroll.
  const onUserInput = () => {
    autoRef.current = false;
  };

  return (
    <div className="board">
      <div className="board-head">
        <div className="board-head-left">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M2.5 11.5l7-7 2.5 2.5-7 7-3 .5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </svg>
          <span className="micro">Board</span>
        </div>
        {subject && <span className="hand board-subject">{subject}</span>}
      </div>

      <div
        className="board-page"
        ref={pageRef}
        onScroll={onScroll}
        onWheel={onUserInput}
        onTouchStart={onUserInput}
        onPointerDown={onUserInput}
        onKeyDown={onUserInput}
      >
        <div className="board-margin" />
        {entries.length === 0 ? (
          <div className="board-empty hand">
            Anything worth keeping will land here.
          </div>
        ) : (
          entries.map((entry, i) => (
            <BoardEntry
              key={entry.id ?? i}
              entry={entry}
              index={i}
              isLatest={i === entries.length - 1}
            />
          ))
        )}
        <div ref={endRef} />
      </div>

      {hasNew && (
        <button className="board-new" onClick={scrollToEnd}>
          New on the board
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M6 2v8M2.5 6.5L6 10l3.5-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}


/* ---------------------------------------------------------------
 * Friend mode: things they mentioned.
 *
 * Same delivery as the board, deliberately quieter — no highlight,
 * no auto-scroll, nothing asking to be read mid-conversation.
 *
 *   { kind: "song" | "place" | "food" | "thing", title, note }
 * ------------------------------------------------------------- */

const DEMO_MENTIONS = [
  { id: 1, kind: "artist", title: "Angèle — Balance ton quoi", note: "stuck in my head all week" },
  { id: 2, kind: "place", title: "La Croix-Rousse", note: "my quartier — the hill with all the stairs" },
  { id: 3, kind: "food", title: "une quenelle", note: "what I ate Sunday — very lyonnais" },
];

function MentionGlyph({ kind }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };
  return (
    <svg className="glyph" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {kind === "song" && (
        <>
          <path d="M6.5 13V3.5l8-1.6V11" {...common} />
          <ellipse cx="4.4" cy="13.4" rx="2.6" ry="2.1" {...common} />
          <ellipse cx="12.4" cy="11.4" rx="2.6" ry="2.1" {...common} />
        </>
      )}
      {kind === "place" && (
        <>
          <path d="M9 16s5.5-5.4 5.5-9A5.5 5.5 0 0 0 3.5 7c0 3.6 5.5 9 5.5 9z" {...common} />
          <circle cx="9" cy="7" r="1.8" {...common} />
        </>
      )}
      {kind === "food" && (
        <>
          <path d="M4 2.5v5a2 2 0 0 0 4 0v-5M6 7.5V15.5" {...common} />
          <path d="M13 15.5V2.8c-1.6.8-2.4 2.4-2.4 4.4s.8 2.6 2.4 2.6" {...common} />
        </>
      )}
      {kind === "artist" && (
        <>
          <path d="M9 2.5a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-5 0V5A2.5 2.5 0 0 1 9 2.5z" {...common} />
          <path d="M4 8.5a5 5 0 0 0 10 0M9 13.5V16" {...common} />
        </>
      )}
      {kind === "film" && (
        <>
          <path d="M2.5 5.5h13v9h-13z" {...common} />
          <path d="M2.5 8.5h13M6 5.5v3M12 5.5v3" {...common} />
        </>
      )}
      {kind === "book" && (
        <>
          <path d="M3 3.5h5a2 2 0 0 1 2 2v9a1.6 1.6 0 0 0-1.6-1.6H3z" {...common} />
          <path d="M15 3.5h-5a2 2 0 0 0-2 2v9a1.6 1.6 0 0 1 1.6-1.6H15z" {...common} />
        </>
      )}
           {!["song", "artist", "place", "food", "film", "book"].includes(kind) && (
        <>
          <path d="M3.5 4.5h11v9h-11z" {...common} />
          <path d="M6 8h6M6 11h4" {...common} />
        </>
      )}
    </svg>
  );
}

function Mentions({ items }) {
  return (
    <aside className="mentions">
      <div className="mentions-head">
        <span className="micro">Mentions</span>
        <svg width="126" height="9" viewBox="0 0 126 9" aria-hidden="true">
          <path
            d="M2 5.4c22-2.6 44-3.4 66-2.6s36 2.2 56 1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {items.length === 0 ? (
        <p className="hand mentions-empty">
          Anything they bring up — a song, a place — lands here.
        </p>
      ) : (
        items.map((m, i) => (
          <div
            className="card"
            key={m.id ?? i}
            style={{ transform: `rotate(${(i % 2 === 0 ? -1 : 1) * (0.35 + (i % 3) * 0.08)}deg)` }}
          >
            <MentionGlyph kind={m.kind} />
            <div className="card-title">{m.title}</div>
            {m.note && <div className="hand card-note">{m.note}</div>}
          </div>
        ))
      )}

      <div className="mentions-foot hand">kept with this conversation — look after, not now</div>
    </aside>
  );
}

/** One row of underlined text toggles. */
function ToggleRow({ label, note, options, value, onChange, disabled }) {
  return (
    <div className="toggle-row">
      <div className="toggle-head">
        <span className="micro">{label}</span>
        {note && <span className="note">{note}</span>}
      </div>
      <div className="toggle-options" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`toggle ${value === o.id ? "is-active" : ""}`}
            onClick={() => onChange(o.id)}
            disabled={disabled}
            aria-pressed={value === o.id}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
const LANDING_LANGS = [
  "Français", "English", "Español", "Italiano",
  "Deutsch", "Português", "Nederlands", "Svenska",
];

function Landing({ onSignIn }) {
  return (
    <div className="landing">
      <div className="landing-top">
        <span className="landing-word">fika</span>
        <button className="landing-signin" onClick={onSignIn}>Sign in</button>
      </div>

      <div className="landing-mid">
        <svg width="104" height="124" viewBox="0 0 60 70" aria-hidden="true">
          <g className="steam" fill="none" stroke="var(--accent)"
             strokeWidth="2.4" strokeLinecap="round">
            <path className="s1" d="M20 20c-3-3.4-3-6.6 0-10s3-6.6 0-10" />
            <path className="s2" d="M30 18c-3-3.4-3-6.6 0-10s3-6.6 0-10" />
            <path className="s3" d="M40 20c-3-3.4-3-6.6 0-10s3-6.6 0-10" />
          </g>
          <g className="cup" fill="none" stroke="var(--ink)" strokeWidth="2.6"
             strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 36h30v13a11 11 0 0 1-11 11h-8a11 11 0 0 1-11-11z" />
            <path d="M42 40h5a6 6 0 0 1 0 12h-5" />
          </g>
        </svg>

        <div className="marquee">
          <div className="track">
            {[...LANDING_LANGS, ...LANDING_LANGS].map((l, i) => (
              <span key={i}>{l}</span>
            ))}
          </div>
        </div>

        <button className="landing-cta" onClick={onSignIn}>Start talking</button>
      </div>

      <div className="landing-bottom">
        <span className="landing-micro">A conversation, not a course</span>
      </div>
    </div>
  );
}

export default function App() {
  const clientRef = useRef(null);
  const audioRef = useRef(null);
  const [connectionState, setConnectionState] = useState("idle");
  const [botSpeaking, setBotSpeaking] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [language, setLanguage] = useState("en");
  const [gender, setGender] = useState("female");
  const [mode, setMode] = useState("friend");
  // With teacher mode hidden, every session is a friend session, whatever
  // the stored mode or the local bot's settings say.
  const activeMode = SHOW_TEACHER ? mode : "friend";
  const [error, setError] = useState(null);
  const [board, setBoard] = useState([]);
  const [mentions, setMentions] = useState([]);
  const [boardSubject, setBoardSubject] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState(null);
  const [profileReady, setProfileReady] = useState(false);
  const [view, setView] = useState("talk");

  // Show what the server will actually start the next session with, rather
  // than assuming our defaults match its globals.
  useEffect(() => {
    if (USE_CLOUD) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(SETTINGS_ENDPOINT);
        if (!res.ok) return;
        const s = await res.json();
        if (cancelled) return;
        if (s.language) setLanguage(s.language);
        if (s.gender) setGender(s.gender);
        if (s.mode) setMode(s.mode);
      } catch {
        // server not up yet, or an older build without the endpoint — fine
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Open with ?demo=board to see the panel without the backend wired up.
  useEffect(() => {
    if (isDemo()) {
      setBoard(DEMO_BOARD);
      setBoardSubject("passé composé — être");
      setMentions(DEMO_MENTIONS);
    }
  }, []);
    useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

    useEffect(() => {
    if (!session) {
      setProfile(null);
      setProfileReady(true);
      return;
    }
    let cancelled = false;
    setProfileReady(false);
    supabase
      .from("profiles")
      .select("*")
      .eq("user_id", session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setProfile(data ?? null);
        setProfileReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  const resetCallState = useCallback(() => {
    setConnectionState("idle");
    setBotSpeaking(false);
    setUserSpeaking(false);
  }, []);

  // Detach the current client and wait for it to fully disconnect. Clearing
  // the ref first means its late callbacks are ignored (see isCurrent below).
  const teardownClient = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    clientRef.current = null;
    await client.disconnect();
  }, []);

  // A fresh client per conversation: a PipecatClient stays "started" after
  // its first session, so reusing one makes the next connect() throw.
  const createClient = useCallback(() => {
    // Callbacks from a client we've already replaced or torn down must not
    // touch the UI — they'd clobber the state of the conversation after it.
    const isCurrent = () => clientRef.current === client;

    const client = new PipecatClient({
      transport: USE_CLOUD ? new DailyTransport() : new SmallWebRTCTransport(),
      enableMic: true,
      enableCam: false,
      callbacks: {
        // Transport-connected isn't the bot being there: on Pipecat Cloud the
        // agent may still be cold-starting. Stay "connecting" until "ready".
        onDisconnected: () => {
          if (!isCurrent()) return;
          clientRef.current = null;
          resetCallState();
        },
        onTransportStateChanged: (state) => {
          if (!isCurrent()) return;
          if (
            state === "authenticating" ||
            state === "authenticated" ||
            state === "connecting" ||
            state === "connected"
          ) {
            setConnectionState("connecting");
          } else if (state === "ready") {
            setConnectionState("connected");
          } else if (state === "disconnecting") {
            setConnectionState("disconnecting");
          }
        },
        onBotStartedSpeaking: () => setBotSpeaking(true),
        onBotStoppedSpeaking: () => setBotSpeaking(false),
        onUserStartedSpeaking: () => setUserSpeaking(true),
        onUserStoppedSpeaking: () => setUserSpeaking(false),
        onTrackStarted: (track, participant) => {
          if (track.kind === "audio" && !participant?.local && audioRef.current) {
            audioRef.current.srcObject = new MediaStream([track]);
          }
        },
        // The teacher writes on the board by sending a message from the
        // server. Shape: { type: "board", entry: {...} } or
        // { type: "board-subject", subject: "..." }.
        onServerMessage: (msg) => {
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "board" && msg.entry) {
            setBoard((prev) => [...prev, { id: prev.length + 1, ...msg.entry }]);
          } else if (msg.type === "mention" && msg.item) {
            setMentions((prev) => [...prev, { id: prev.length + 1, ...msg.item }]);
          } else if (msg.type === "board-subject") {
            setBoardSubject(msg.subject ?? null);
          }
        },
        onError: (err) => {
          console.error(err);
          if (!isCurrent()) return;
          setError(typeof err === "string" ? err : err?.message || "Something went wrong.");
          setConnectionState("idle");
        },
      },
    });

    clientRef.current = client;
    return client;
  }, [resetCallState]);

  const handleConnect = useCallback(async () => {
    setError(null);
    if (!isDemo()) {
      setBoard([]);
      setBoardSubject(null);
      setMentions([]);
    }
    setConnectionState("connecting");

    // Whatever the last client's state — ended, failed, or still live after
    // an error — it must be fully gone before a new one starts.
    try {
      await teardownClient();
    } catch (err) {
      console.error("Couldn't disconnect the previous client:", err);
      setError("Couldn't end the previous conversation. Please try again.");
      setConnectionState("idle");
      return;
    }

    const settings = {
      language,
      gender,
      mode: activeMode,
      cefr_level: profile?.levels?.[language] ?? null,
      age_range: profile?.age_range ?? null,
      // IANA name, e.g. "Europe/Paris": the persona's sense of today and
      // time of day. The bot falls back to New York if it doesn't know it.
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };

    if (!USE_CLOUD) {
      try {
        await fetch(LANGUAGE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language }),
        });
        await fetch(PERSONA_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gender }),
        });
        await fetch(MODE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: activeMode }),
        });
        await fetch(USER_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...settings,
            user_id: session?.user?.id ?? null,
          }),
        });
      } catch (err) {
        console.error("Couldn't set session options:", err);
      }
    }

    const client = createClient();
    try {
      if (USE_CLOUD) {
        // Ask for the session here rather than using state: getSession refreshes
        // an expired token, which a long-idle tab may be holding.
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!accessToken) throw new Error("Please sign in again.");

        const res = await fetch(CONNECT_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(settings),
        });
        if (!res.ok) {
          const text = await res.text();
          // Rate limited: the server's message is written for the user.
          if (res.status === 429) {
            let message = "You've started a lot of conversations. Try again later.";
            try {
              message = JSON.parse(text).message || message;
            } catch {
              // not JSON — keep the fallback
            }
            throw new Error(message);
          }
          throw new Error(text);
        }
        const { dailyRoom, dailyToken } = await res.json();
        await client.connect({ url: dailyRoom, token: dailyToken });
      } else {
        await client.connect({ connection_url: SERVER_URL });
      }
      // connect() resolves once the bot says it's ready — the same moment
      // as the "ready" transport state, in case that event was missed.
      if (clientRef.current === client) setConnectionState("connected");
    } catch (err) {
      console.error(err);
      setError(err?.message || "Couldn't reach the bot. Is it running?");
      // Release the half-started client (mic, transport) and drop it, so
      // the next attempt starts clean. Only if it's still ours: a newer
      // attempt may have replaced it meanwhile.
      if (clientRef.current === client) {
        try {
          await teardownClient();
        } catch (teardownErr) {
          console.error("Couldn't disconnect the failed client:", teardownErr);
        }
      }
      resetCallState();
    }
  }, [createClient, teardownClient, resetCallState, language, gender, activeMode, session, profile]);

  const handleDisconnect = useCallback(async () => {
    setConnectionState("disconnecting");
    try {
      await teardownClient();
    } catch (err) {
      console.error(err);
      setError("Couldn't end the conversation cleanly.");
    }
    // teardownClient detached the client, so its onDisconnected is ignored;
    // reset here instead.
    resetCallState();
  }, [teardownClient, resetCallState]);

  useEffect(() => {
    return () => {
      // Unmount: nothing to update, just release the call.
      teardownClient().catch((err) => console.error(err));
    };
  }, [teardownClient]);

  const isConnected = connectionState === "connected";
  const isBusy = connectionState === "connecting" || connectionState === "disconnecting";
  const locked = isConnected || isBusy;

  const personaName = PERSONA_NAMES[language][gender];
  const modeLabel = MODES.find((m) => m.id === activeMode)?.label ?? "";
  const languageLabel = LANGUAGES.find((l) => l.code === language)?.label ?? "";
  const showBoard = activeMode === "teacher";
  const showMentions = activeMode === "friend";
  
   if(!authReady) return <div className="fika" />;
   if (!session) return <Landing onSignIn={signInWithGoogle} />;
   if (!profileReady) return <div className="fika" />;
   if (!profile) return <Onboarding session={session} onComplete={setProfile} />;
  if (view === "you")
    return (
      <Profile
        session={session}
        profile={profile}
        onProfileChange={setProfile}
        onBack={() => setView("talk")}
        SpeakerMark={SpeakerMark}
        Board={Board}
        Mentions={Mentions}
      />
    );
   
   return (
    <div className={`fika ${isConnected && showBoard ? "fika-board" : ""}`}>
      <audio ref={audioRef} autoPlay playsInline />

    <header className="topbar">
        <span className="wordmark">fika</span>
        <span className="topbar-right">
          <span className="micro">
            {isConnected ? `${languageLabel} · ${modeLabel}` : whenItIs()}
          </span>
          {!isConnected && (
            <button className="linkbtn" onClick={() => setView("you")}>
              You
            </button>
          )}
          {!isConnected && (
            <button className="linkbtn" onClick={signOut}>
              Sign out
            </button>
          )}
        </span>
      </header>

      {!isConnected ? (
        <main className="stage">
          <section className="persona-col rise d1">
            <span className="micro">Today</span>
            <div className="name-row">
              <SpeakerMark name={personaName} size={64} className="breathe" />
              <h1 className="display">{personaName}</h1>
            </div>
            <p className="blurb">{PERSONA_BLURBS[personaName]}</p>
            <p className="note mode-note">
              {activeMode === "teacher"
                ? `${personaName} will teach a short lesson and correct you as you go.`
                : `Just a conversation — ${personaName} won't stop to correct you.`}
            </p>
          </section>

          <section className="controls-col rise d2">
            <div className="toggles">
              <ToggleRow
                label="Language"
                options={LANGUAGES.map((l) => ({ id: l.code, label: l.label }))}
                value={language}
                onChange={setLanguage}
                disabled={locked}
              />
              <hr className="rule" />
              <ToggleRow
                label="Voice"
                options={[
                  { id: "female", label: PERSONA_NAMES[language].female },
                  { id: "male", label: PERSONA_NAMES[language].male },
                ]}
                value={gender}
                onChange={setGender}
                disabled={locked}
              />
              {SHOW_TEACHER && (
                <>
                  <hr className="rule" />
                  <ToggleRow
                    label="Mode"
                    note="applies to your next session"
                    options={MODES}
                    value={mode}
                    onChange={setMode}
                    disabled={locked}
                  />
                </>
              )}
            </div>

            <div className="action">
              <button className="cta" onClick={handleConnect} disabled={isBusy}>
                {connectionState === "connecting" ? "Connecting…" : "Start talking"}
              </button>
              <span className="footnote">{STATUS_TEXT[connectionState]}</span>
            </div>

            {error && <div className="error">{error}</div>}
          </section>
        </main>
      ) : (
        <main
          className={`stage ${showBoard ? "stage-board" : showMentions ? "stage-mentions" : "stage-live"}`}
        >
          <section className="live rise d1">
            {/* No box of its own on desktop; the header strip on phones. */}
            <div className="live-head">
              <div className="name-row">
                <SpeakerMark name={personaName} size={showBoard ? 62 : 72} className="breathe" />
                <h1 className="display">{personaName}</h1>
              </div>
              <span className="micro">
                <span className="live-ctx">
                  {languageLabel} · {modeLabel} ·{" "}
                </span>
                {botSpeaking ? "speaking" : userSpeaking ? "listening" : "waiting"}
              </span>
            </div>

            <div
              className={`wave ${botSpeaking ? "is-bot" : ""} ${userSpeaking ? "is-user" : ""}`}
              aria-hidden="true"
            >
              {Array.from({ length: showBoard ? 12 : 14 }).map((_, i) => (
                <span className="bar" key={i} />
              ))}
            </div>

            <p className="live-status">
              {botSpeaking
                ? showBoard
                  ? `${personaName} is explaining the last thing on the board.`
                  : `${personaName} is speaking.`
                : userSpeaking
                  ? "Go on — you've got the floor."
                  : "Answer out loud whenever you're ready. There's no timer on you."}
            </p>

            <button
              className="cta"
              onClick={handleDisconnect}
              disabled={connectionState === "disconnecting"}
            >
              {connectionState === "disconnecting" ? "Ending…" : "End conversation"}
            </button>

            {error && <div className="error">{error}</div>}
          </section>

          {showBoard && <Board entries={board} subject={boardSubject} />}
          {showMentions && <Mentions items={mentions} />}
        </main>
      )}
    </div>
  );
}
