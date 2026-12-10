// MCP server (Streamable HTTP, JSON responses only): notify Anando, or ask and wait for his reply.
// Auth: Authorization: Bearer <AGENT_TOKENS token>.
import type { APIRoute } from "astro";
import { authorize, ask, send } from "../../lib/notify";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const tools = [{
  name: "notify",
  description: "Send Anando a push notification (phone + watch). Use when work is done or you need his attention.",
  inputSchema: {
    type: "object",
    properties: {
      message: { type: "string", description: "What happened. Up to 1000 chars." },
      title: { type: "string", description: "Optional short headline." },
    },
    required: ["message"],
  },
}, {
  name: "ask",
  description:
    "Ask Anando a question and wait up to 4 minutes for his reply (he answers from phone/watch). Returns his reply text, or says there was no reply.",
  inputSchema: {
    type: "object",
    properties: { question: { type: "string", description: "The question. Up to 1000 chars." } },
    required: ["question"],
  },
}];

const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError && { isError }) });

export const POST: APIRoute = async ({ request }) => {
  const agent = await authorize(request.headers.get("authorization"));
  if (!agent) return json({ error: "unauthorized" }, 401);

  const msg = await request.json().catch(() => null);
  if (!msg || typeof msg !== "object" || Array.isArray(msg))
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  if (msg.id === undefined) return new Response(null, { status: 202 }); // notifications

  const reply = (result: unknown) => json({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: msg.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "anandoghose-notify", version: "1.0.0" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools });
    case "tools/call": {
      const { name, arguments: args = {} } = msg.params ?? {};
      const body = String((name === "ask" ? args.question : args.message) ?? "").trim();
      if (!body || (name !== "notify" && name !== "ask"))
        return reply(text("Use 'notify' with a message or 'ask' with a question.", true));
      try {
        if (name === "notify") {
          await send(agent, body, typeof args.title === "string" ? args.title.trim() : undefined);
          return reply(text("Sent."));
        }
        const answer = await ask(agent, body);
        return reply(text(answer === null ? "No reply from Anando within 4 minutes." : `Anando replied: ${answer}`));
      } catch {
        return reply(text("Could not deliver.", true));
      }
    }
    default:
      return json({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
  }
};

export const GET: APIRoute = () => new Response(null, { status: 405, headers: { allow: "POST" } });
