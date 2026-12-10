# Agent Notify Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents ping Anando's phone/watch via anandoghose.com → Telegram.
**Architecture:** Shared lib (auth + send) behind two Astro API routes: plain POST and hand-rolled MCP JSON-RPC.
**Tech Stack:** Astro 5 API routes on Vercel, Telegram Bot API, `npx tsx --test` (node 20, no type stripping).
**Spec:** `docs/superpowers/specs/2026-12-10-agent-notify-design.md`

## Global Constraints
- No new dependencies.
- Env: `AGENT_TOKENS="name:token,..."`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; read as `import.meta.env.X ?? process.env.X` (house pattern).
- Title ≤ 100 chars, message ≤ 1000 chars (truncate, don't reject).
- Bad/missing token → 401. Compare tokens with `timingSafeEqual` on sha256 digests (as `questions.ts`).

## Review Focus
- Empty `AGENT_TOKENS` / unset → every request 401, never "allow all".
- Token containing `:` → split on first `:` only.
- Empty/whitespace message → 400.
- Telegram failure → 502, not 200.
- MCP notification messages (no `id`) → 202 with empty body.

---

### Task 1: `src/lib/notify.ts`
**Interfaces — Produces:** `agentFor(auth: string | null, tokens?: string): string | null`; `clip(s: string, n: number): string`; `send(agent: string, message: string, title?: string): Promise<void>` (throws on non-OK).
- [ ] Test `src/lib/notify.test.ts`: agentFor valid → name; wrong/missing/empty-env → null; token with `:` works; clip truncates with `…`.
- [ ] Run `npx -y tsx --test src/lib/notify.test.ts` → FAIL; implement; → PASS.
- [ ] `send` POSTs `sendMessage` with text `🤖 <agent>\n<title>\n\n<message>`.

### Task 2: `src/pages/api/notify.ts`
- [ ] `POST`: auth → 401; JSON `{message, title?}`; empty message → 400; send; Telegram error → 502; else `{ok:true}`.

### Task 3: `src/pages/api/mcp.ts`
- [ ] `POST` JSON-RPC: auth → 401; no `id` → 202; `initialize` (echo protocolVersion, `capabilities.tools`), `tools/list` (one `notify` tool, schema `{message, title?}`), `tools/call` → content text "sent"/`isError`; unknown → -32601. `GET` → 405.
- [ ] Verify: `astro build`; curl both routes against `astro dev` with fake token → 401 / 202 / tools list.
- [ ] Commit.
