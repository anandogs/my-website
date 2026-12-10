// MCP server (Streamable HTTP, JSON responses only): notify Anando, or ask and wait for his reply.
// Auth: Authorization: Bearer <key>. Without an approved key the only tool is request_access.
import type { APIRoute } from "astro";
import { access, ask, clip, requestAccess, send, validName } from "../../lib/notify";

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

const requestTool = {
  name: "request_access",
  description:
    "You are not authorized to message Anando yet. Call this with a name for your machine and your purpose; he approves or rejects it from his phone. Returns a key to configure on this MCP server.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Machine name: lowercase letters, digits, dashes, 2-32 chars (e.g. priya-laptop)." },
      purpose: { type: "string", description: "Who you are and why you want to message Anando. Up to 200 chars." },
    },
    required: ["name", "purpose"],
  },
};

const notYet: Record<string, string> = {
  pending: "Your access request is waiting for Anando's approval. Try again after he approves.",
  rejected: "Access denied: Anando rejected or removed this machine.",
};

const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError && { isError }) });

export const POST: APIRoute = async ({ request }) => {
  const who = await access(request.headers.get("authorization"));
  const agent = who?.status === "approved" ? who.name : null;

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
        ...(!agent && {
          instructions: who ? notYet[who.status] : "Not authorized yet: call request_access with your machine name and purpose.",
        }),
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: agent ? tools : [requestTool] });
    case "tools/call": {
      const { name, arguments: args = {} } = msg.params ?? {};
      if (!agent) {
        if (name !== "request_access")
          return reply(text(who ? notYet[who.status] : "Not authorized. Call request_access first.", true));
        return reply(await requestFromAgent(args));
      }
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

async function requestFromAgent(args: Record<string, unknown>) {
  const purpose = typeof args.purpose === "string" ? clip(args.purpose.trim(), 200) : "";
  if (!validName(args.name) || !purpose)
    return text("Need name (lowercase letters, digits, dashes, 2-32 chars) and purpose.", true);
  try {
    const result = await requestAccess(args.name, purpose);
    if ("error" in result) return text(`Request failed: ${result.error}.`, true);
    return text(`Request sent; Anando will approve or reject it from his phone.

Your key (secret, shown once): ${result.key}

Configure this MCP server to send the header "Authorization: Bearer ${result.key}".
Claude Code (use this server's configured name in place of anando):
  claude mcp remove anando && claude mcp add --transport http anando https://www.anandoghose.com/api/mcp --header "Authorization: Bearer ${result.key}"
Then reconnect (/mcp). notify and ask work once he approves; until then calls say approval is pending.`);
  } catch {
    return text("Could not send the request.", true);
  }
}

export const GET: APIRoute = () => new Response(null, { status: 405, headers: { allow: "POST" } });
