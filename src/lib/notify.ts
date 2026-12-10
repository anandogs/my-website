// Agents on Anando's machines ping his phone/watch: token check + Telegram relay.
// Replies: Telegram webhook stores them in private Blob as replies/<question message_id>.json.
// Open questions sit in pending/<message_id>.json; a plain (non-swipe) reply answers the oldest (FIFO).
import { createHash, timingSafeEqual } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";

export const env = (key: string): string | undefined =>
  (import.meta.env?.[key] as string | undefined) ?? process.env[key];

export const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const digest = (value: string) => createHash("sha256").update(value).digest();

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

/** Telegram message ids grow, so the smallest pending id is the oldest question. */
export function oldestPending(pathnames: string[]): number | null {
  const ids = pathnames.map((p) => Number(p.match(/^pending\/(\d+)\.json$/)?.[1])).filter(Number.isFinite);
  return ids.length ? Math.min(...ids) : null;
}

/** Stores Anando's answer. questionId null = plain message -> oldest open question. Returns the agent, or null if none waiting. */
export async function answer(questionId: number | null, text: string): Promise<string | null> {
  const id = questionId ?? oldestPending((await list({ prefix: "pending/", token: blobToken() })).blobs.map((b) => b.pathname));
  if (id === null) return null;
  const pending = await read(pendingPath(id));
  if (!pending) return null; // already answered or timed out
  await write(replyPath(id), { text, at: new Date().toISOString() });
  await close(id);
  return pending.agent;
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
