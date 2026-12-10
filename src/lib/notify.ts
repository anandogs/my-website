// Agents on Anando's machines ping his phone/watch: token check + Telegram relay.
import { createHash, timingSafeEqual } from "node:crypto";

const env = (key: string): string | undefined =>
  (import.meta.env?.[key] as string | undefined) ?? process.env[key];

const digest = (value: string) => createHash("sha256").update(value).digest();

/** AGENT_TOKENS="laptop:secret,server:secret" -> agent name for a matching bearer token. */
export function agentFor(auth: string | null, tokens = env("AGENT_TOKENS")): string | null {
  const given = auth?.replace(/^Bearer /, "") ?? "";
  if (!given || !tokens) return null;
  for (const pair of tokens.split(",")) {
    const at = pair.indexOf(":");
    if (at < 1) continue;
    const token = pair.slice(at + 1).trim();
    if (token && timingSafeEqual(digest(given), digest(token))) return pair.slice(0, at).trim();
  }
  return null;
}

export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export async function send(agent: string, message: string, title?: string): Promise<void> {
  const bot = env("TELEGRAM_BOT_TOKEN");
  const chat = env("TELEGRAM_CHAT_ID");
  if (!bot || !chat) throw new Error("Telegram is not configured");
  const text = [`🤖 ${agent}`, ...(title ? [clip(title, 100)] : []), "", clip(message, 1000)].join("\n");
  const res = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}`);
}
