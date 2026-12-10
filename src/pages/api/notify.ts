// Agents ping Anando: POST {message, title?} with Authorization: Bearer <AGENT_TOKENS token>.
import type { APIRoute } from "astro";
import { authorize, send } from "../../lib/notify";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const POST: APIRoute = async ({ request }) => {
  const agent = await authorize(request.headers.get("authorization"));
  if (!agent) return json({ error: "unauthorized: request access at https://www.anandoghose.com/api/access (or approval pending)" }, 401);

  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return json({ error: "message required" }, 400);
  const title = typeof body.title === "string" ? body.title.trim() : undefined;

  try {
    await send(agent, message, title);
  } catch {
    return json({ error: "could not deliver" }, 502);
  }
  return json({ ok: true });
};
