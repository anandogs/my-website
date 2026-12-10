// Agents on Anando's machines ping his phone/watch: token check + Telegram relay.
// Replies: Telegram webhook stores them in private Blob as replies/<question message_id>.json.
// Open questions sit in pending/<message_id>.json; a plain (non-swipe) reply answers the oldest (FIFO).
// Anyone can request access (machines/<name>.json); Anando approves/rejects via the same queue.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";

export const env = (key: string): string | undefined =>
  (import.meta.env?.[key] as string | undefined) ?? process.env[key];

export const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const digest = (value: string) => createHash("sha256").update(value).digest();
const HOUR = 3_600_000;

/** AGENT_TOKENS="laptop:secret,server:secret" -> agent name for a matching bearer token. */
export function agentFor(auth: string | null, tokens = env("AGENT_TOKENS")): string | null {
  const given = auth?.replace(/^Bearer /, "") ?? "";
  if (!given || !tokens) return null;
  for (const pair of tokens.split(",")) {
    const at = pair.indexOf(":");
    if (at < 1) continue;
    const token = pair.slice(at + 1).trim();
    if (token && same(given, token)) return pair.slice(0, at).trim();
  }
  return null;
}

export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Sends to Anando's chat; returns the Telegram message_id. */
export async function telegram(text: string, extra: Record<string, unknown> = {}): Promise<number> {
  const bot = env("TELEGRAM_BOT_TOKEN");
  const chat = env("TELEGRAM_CHAT_ID");
  if (!bot || !chat) throw new Error("Telegram is not configured");
  const res = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, ...extra }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}`);
  return (await res.json()).result.message_id;
}

export const send = (agent: string, message: string, title?: string) =>
  telegram([`🤖 ${agent}`, ...(title ? [clip(title, 100)] : []), "", clip(message, 1000)].join("\n"));

const blobToken = () => env("BLOB_READ_WRITE_TOKEN");
const replyPath = (id: number) => `replies/${id}.json`;
const pendingPath = (id: number) => `pending/${id}.json`;

const write = (path: string, body: unknown) =>
  put(path, JSON.stringify(body), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
    token: blobToken(),
  });

async function read(path: string): Promise<Record<string, string> | null> {
  try {
    const file = await get(path, { access: "private", token: blobToken() });
    if (!file || file.statusCode !== 200) return null;
    return JSON.parse(await new Response(file.stream).text());
  } catch {
    return null;
  }
}

const close = (id: number) => del(pendingPath(id), { token: blobToken() }).catch(() => {});

/** Telegram message ids grow, so the smallest id is the oldest. Entries over an hour old are stale. */
export function oldestPending(blobs: { pathname: string; uploadedAt: Date }[], now = Date.now()): number | null {
  const ids = blobs
    .filter((b) => now - b.uploadedAt.getTime() < HOUR)
    .map((b) => Number(b.pathname.match(/^pending\/(\d+)\.json$/)?.[1]))
    .filter(Number.isFinite);
  return ids.length ? Math.min(...ids) : null;
}

export function decision(text: string): boolean | null {
  if (/^\s*(y|yes|ok|okay|approve|allow|sure|👍)\b/iu.test(text) || text.trim().startsWith("👍")) return true;
  if (/^\s*(n|no|nope|reject|block|deny)\b/iu.test(text) || text.trim().startsWith("👎")) return false;
  return null;
}

/** Handles Anando's message for a question (questionId null = oldest open). Returns the ack to send him. */
export async function answer(questionId: number | null, text: string): Promise<string> {
  const id = questionId ?? oldestPending((await list({ prefix: "pending/", token: blobToken() })).blobs);
  const pending = id === null ? null : await read(pendingPath(id));
  if (id === null || !pending) return "No agent is waiting on that.";
  if (pending.machine) {
    const yes = decision(text);
    if (yes === null) return `Reply yes or no for ${pending.machine}.`;
    const machine = await read(machinePath(pending.machine));
    if (machine) await write(machinePath(pending.machine), { ...machine, status: yes ? "approved" : "rejected" });
    await close(id);
    return yes ? `✅ ${pending.machine} approved` : `🚫 ${pending.machine} blocked`;
  }
  await write(replyPath(id), { text, at: new Date().toISOString() });
  await close(id);
  return `→ ${pending.agent}`;
}

// --- Access requests: key = "<name>.<secret>", stored as sha256(secret). ---

const machinePath = (name: string) => `machines/${name}.json`;
const hash = (secret: string) => digest(secret).toString("hex");

export const validName = (name: unknown): name is string =>
  typeof name === "string" && /^[a-z0-9][a-z0-9-]{1,31}$/.test(name);

export function splitKey(auth: string | null) {
  const m = auth?.replace(/^Bearer /, "").match(/^([a-z0-9][a-z0-9-]{1,31})\.([0-9a-f]+)$/);
  return m ? { name: m[1], secret: m[2] } : null;
}

const staticNames = () => (env("AGENT_TOKENS") ?? "").split(",").map((p) => p.split(":")[0].trim());

export async function requestAccess(name: string, reason: string): Promise<{ key: string } | { error: string; status: number }> {
  if (staticNames().includes(name)) return { error: "name taken", status: 409 };
  const existing = await read(machinePath(name));
  const stale = existing?.status === "pending" && Date.now() - Date.parse(existing.at) > HOUR;
  if (existing && !stale) return { error: `name taken (${existing.status})`, status: 409 };

  const recent = (await list({ prefix: "machines/", token: blobToken() })).blobs.filter(
    (b) => Date.now() - b.uploadedAt.getTime() < HOUR,
  );
  const open = (await Promise.all(recent.map((b) => read(b.pathname)))).filter((m) => m?.status === "pending");
  if (open.length >= 3) return { error: "too many pending requests, try again later", status: 429 };

  const secret = randomBytes(24).toString("hex");
  await write(machinePath(name), { name, reason, status: "pending", hash: hash(secret), at: new Date().toISOString() });
  const id = await telegram(`🆕 ${name} wants to chat:\n"${reason}"\n\nReply yes / no`);
  await write(pendingPath(id), { machine: name });
  return { key: `${name}.${secret}` };
}

/** Who is calling: static AGENT_TOKENS (always approved), then machines by key. null = unknown key. */
export async function access(auth: string | null): Promise<{ name: string; status: string } | null> {
  const known = agentFor(auth);
  if (known) return { name: known, status: "approved" };
  const k = splitKey(auth);
  if (!k) return null;
  const m = await read(machinePath(k.name));
  return m && same(hash(k.secret), m.hash) ? { name: k.name, status: m.status } : null;
}

export async function authorize(auth: string | null): Promise<string | null> {
  const who = await access(auth);
  return who?.status === "approved" ? who.name : null;
}

/** Telegram commands: /list, /remove <name>. null = not a command. */
export async function command(text: string): Promise<string | null> {
  const [cmd, name] = text.trim().split(/\s+/);
  if (cmd === "/list") {
    const blobs = (await list({ prefix: "machines/", token: blobToken() })).blobs;
    const all = (await Promise.all(blobs.map((b) => read(b.pathname)))).filter(Boolean);
    return all.length ? all.map((m) => `${m!.name} — ${m!.status}`).join("\n") : "No machines yet.";
  }
  if (cmd === "/remove") {
    const m = validName(name) ? await read(machinePath(name)) : null;
    if (!m) return `No machine called ${name ?? "?"}.`;
    await write(machinePath(name), { ...m, status: "rejected" });
    return `🚫 ${name} removed`;
  }
  return null;
}

/** Asks Anando, then polls for his reply. null = no reply within waitMs. */
export async function ask(agent: string, question: string, waitMs = 240_000): Promise<string | null> {
  const id = await send(agent, question, "❓ needs your answer");
  await write(pendingPath(id), { agent });
  try {
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 3000));
      const reply = await read(replyPath(id));
      if (reply) return reply.text;
    }
    return null;
  } finally {
    await close(id);
  }
}

type Update = { message?: { chat?: { id?: number }; text?: string; reply_to_message?: { message_id?: number; from?: { is_bot?: boolean } } } };

/** A Telegram update -> Anando's message (questionId set for swipe-replies to the bot), or null (ignore). */
export function replyFrom(update: Update, chatId: string | undefined) {
  const m = update?.message;
  if (!chatId || !m?.text || String(m.chat?.id) !== chatId) return null;
  const q = m.reply_to_message;
  return { questionId: q?.message_id && q.from?.is_bot ? q.message_id : null, text: m.text };
}
