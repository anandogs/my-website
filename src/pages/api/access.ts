// Anyone can ask to ping Anando: POST {name, reason} -> key (works once he says yes on Telegram).
import type { APIRoute } from "astro";
import { clip, requestAccess, validName } from "../../lib/notify";

export const prerender = false;

const MCP = "https://www.anandoghose.com/api/mcp";

const howTo = `Ask Anando for access (he approves from his phone):

curl -X POST https://www.anandoghose.com/api/access \\
  -H "content-type: application/json" \\
  -d '{"name":"your-machine","reason":"why you want to ping him"}'

name: lowercase letters, digits, dashes (2-32). You get back a key and the claude mcp add command.
`;

export const GET: APIRoute = () => new Response(howTo, { headers: { "content-type": "text/plain; charset=utf-8" } });

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const name = body?.name;
  const reason = typeof body?.reason === "string" ? clip(body.reason.trim(), 200) : "";
  if (!validName(name) || !reason)
    return new Response(`Need JSON {name, reason}.\n\n${howTo}`, { status: 400 });

  let result;
  try {
    result = await requestAccess(name, reason);
  } catch (error) {
    console.error("access request", error);
    return new Response("Could not send the request.\n", { status: 502 });
  }
  if ("error" in result) return new Response(`${result.error}\n`, { status: result.status });

  return new Response(
    `Requested. Anando gets a message and approves or rejects it; until then the key returns 401.

Key (shown once, keep it secret): ${result.key}

Claude Code:
  claude mcp add --transport http anando ${MCP} --header "Authorization: Bearer ${result.key}"

Plain HTTP:
  curl -X POST https://www.anandoghose.com/api/notify -H "Authorization: Bearer ${result.key}" \\
    -H "content-type: application/json" -d '{"message":"hello"}'
`,
    { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } },
  );
};
