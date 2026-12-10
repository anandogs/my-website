// Telegram webhook: Anando's answers to agent questions (swipe-reply = that question, plain = oldest open).
// Trust: secret header set at setWebhook (TELEGRAM_WEBHOOK_SECRET) + his chat id only.
import type { APIRoute } from "astro";
import { answer, env, replyFrom, same, telegram } from "../../lib/notify";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const secret = env("TELEGRAM_WEBHOOK_SECRET");
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!secret || !given || !same(given, secret)) return new Response(null, { status: 401 });

  const reply = replyFrom(await request.json().catch(() => null), env("TELEGRAM_CHAT_ID"));
  try {
    if (reply) {
      const agent = await answer(reply.questionId, reply.text);
      await telegram(agent ? `→ ${agent}` : "No agent is waiting on that.");
    }
  } catch (error) {
    console.error("telegram webhook", error);
  }
  return new Response(null, { status: 200 }); // always 200, or Telegram retries forever
};
