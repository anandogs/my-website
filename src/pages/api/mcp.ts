// MCP server (Streamable HTTP, JSON responses only) with one tool: notify Anando.
// Auth: Authorization: Bearer <AGENT_TOKENS token>.
import type { APIRoute } from "astro";
import { agentFor, send } from "../../lib/notify";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const tool = {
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
};

export const POST: APIRoute = async ({ request }) => {
  const agent = agentFor(request.headers.get("authorization"));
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
      return reply({ tools: [tool] });
    case "tools/call": {
      const args = msg.params?.arguments ?? {};
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (msg.params?.name !== "notify" || !message)
        return reply({ content: [{ type: "text", text: "Need tool 'notify' with a message." }], isError: true });
      try {
        await send(agent, message, typeof args.title === "string" ? args.title.trim() : undefined);
        return reply({ content: [{ type: "text", text: "Sent." }] });
      } catch {
        return reply({ content: [{ type: "text", text: "Could not deliver." }], isError: true });
      }
    }
    default:
      return json({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
  }
};

export const GET: APIRoute = () => new Response(null, { status: 405, headers: { allow: "POST" } });
