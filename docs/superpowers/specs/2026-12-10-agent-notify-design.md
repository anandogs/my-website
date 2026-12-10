# Agent notify — design

**Why:** agents on many machines need to ping Anando (phone + watch). Agents talk only to anandoghose.com so corporate proxies/VPNs don't block it; Vercel relays to Telegram.

**Goals:** one-way notification, token auth per machine, sender name shown. **Non-goals:** replies, history, public UI, captcha.

**Approaches:** Telegram (picked: free, watch support, replies possible later) · Pushover ($5, notify-only) · ntfy (rougher watch UX).

**Design**
- `src/lib/notify.ts`: `checkToken(header) -> name | null`, `send(name, title, message)` → Telegram `sendMessage`.
- `POST /api/notify` `{title?, message}` + `Authorization: Bearer <token>`.
- `POST /api/mcp`: hand-rolled JSON-RPC (Streamable HTTP, JSON responses): `initialize`, `tools/list`, `tools/call notify`, notifications → 202.
- Env: `AGENT_TOKENS="laptop:xxx,server:yyy"`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
- Message capped ~1000 chars, title 100. Bad/missing token → 401. No deps added.
