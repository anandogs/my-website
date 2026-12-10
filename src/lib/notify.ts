// Agents on Anando's machines ping his phone/watch: token check + Telegram relay.
// Replies: Telegram webhook stores them in private Blob as replies/<question message_id>.json.
import { createHash, timingSafeEqual } from "node:crypto";
import { get, put } from "@vercel/blob";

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
const replyPath = (questionId: number) => `replies/${questionId}.json`;

export const saveReply = (questionId: number, text: string) =>
  put(replyPath(questionId), JSON.stringify({ text, at: new Date().toISOString() }), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
    token: blobToken(),
  });

async function readReply(questionId: number): Promise<string | null> {
  try {
    const file = await get(replyPath(questionId), { access: "private", token: blobToken() });
    if (!file || file.statusCode !== 200) return null;
    return JSON.parse(await new Response(file.stream).text()).text ?? null;
  } catch {
    return null;
  }
}

/** Asks Anando, then polls for his swipe-reply. null = no reply within waitMs. */
export async function ask(agent: string, question: string, waitMs = 240_000): Promise<string | null> {
  const id = await send(agent, question, "❓ needs your answer — swipe to reply");
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000));
    const reply = await readReply(id);
    if (reply !== null) return reply;
  }
  return null;
}

type Update = { message?: { chat?: { id?: number }; text?: string; reply_to_message?: { message_id?: number; from?: { is_bot?: boolean } } } };

/** A Telegram update -> Anando's reply to a bot question, "not-a-reply", or null (ignore). */
export function replyFrom(update: Update, chatId: string | undefined) {
  const m = update?.message;
  if (!chatId || !m?.text || String(m.chat?.id) !== chatId) return null;
  const q = m.reply_to_message;
  if (!q?.message_id || !q.from?.is_bot) return "not-a-reply" as const;
  return { questionId: q.message_id, text: m.text };
}
