// Telegram webhook: Anando's swipe-replies to agent questions, stored for the waiting agent.
// Trust: secret header set at setWebhook (TELEGRAM_WEBHOOK_SECRET) + his chat id only.
import type { APIRoute } from "astro";
import { env, replyFrom, same, saveReply, telegram } from "../../lib/notify";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const secret = env("TELEGRAM_WEBHOOK_SECRET");
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!secret || !given || !same(given, secret)) return new Response(null, { status: 401 });

  const reply = replyFrom(await request.json().catch(() => null), env("TELEGRAM_CHAT_ID"));
  try {
    if (reply === "not-a-reply") await telegram("Swipe-reply to a question so I know which agent it's for.");
    else if (reply) await saveReply(reply.questionId, reply.text);
  } catch (error) {
    console.error("telegram webhook", error);
  }
  return new Response(null, { status: 200 }); // always 200, or Telegram retries forever
};
