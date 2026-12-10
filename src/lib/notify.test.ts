import { test } from "node:test";
import assert from "node:assert/strict";
import { agentFor, clip, decision, oldestPending, replyFrom, splitKey, validName } from "./notify.ts";

const tokens = "laptop:abc,server:x:y";

test("agentFor maps bearer token to agent name", () => {
  assert.equal(agentFor("Bearer abc", tokens), "laptop");
  assert.equal(agentFor("Bearer x:y", tokens), "server");
});

test("agentFor rejects wrong, missing, and unset", () => {
  assert.equal(agentFor("Bearer nope", tokens), null);
  assert.equal(agentFor(null, tokens), null);
  assert.equal(agentFor("Bearer ", tokens), null);
  assert.equal(agentFor("Bearer abc", ""), null);
  assert.equal(agentFor("Bearer abc", undefined), null);
});

test("clip truncates with ellipsis", () => {
  assert.equal(clip("hello", 10), "hello");
  assert.equal(clip("hello world", 5), "hell…");
});

test("replyFrom accepts only Anando's messages; swipe-replies carry the question id", () => {
  const msg = (extra: object) => ({ message: { chat: { id: 42 }, text: "go", ...extra } });
  const toBot = { reply_to_message: { message_id: 7, from: { is_bot: true } } };
  assert.deepEqual(replyFrom(msg(toBot), "42"), { questionId: 7, text: "go" });
  assert.deepEqual(replyFrom(msg({}), "42"), { questionId: null, text: "go" });
  assert.deepEqual(replyFrom(msg({ reply_to_message: { message_id: 3, from: { is_bot: false } } }), "42"), { questionId: null, text: "go" });
  assert.equal(replyFrom({ message: { chat: { id: 99 }, text: "go", ...toBot } }, "42"), null);
  assert.equal(replyFrom(msg(toBot), undefined), null);
  assert.equal(replyFrom({ edited_message: {} } as never, "42"), null);
});

test("oldestPending is FIFO by numeric message id and skips entries older than an hour", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const b = (pathname: string, minsAgo = 1) => ({ pathname, uploadedAt: new Date(now - minsAgo * 60_000) });
  assert.equal(oldestPending([b("pending/120.json"), b("pending/99.json"), b("pending/1000.json")], now), 99);
  assert.equal(oldestPending([b("pending/5.json", 61), b("pending/8.json")], now), 8);
  assert.equal(oldestPending([], now), null);
  assert.equal(oldestPending([b("pending/junk.json")], now), null);
});

test("decision reads yes/no loosely, else null", () => {
  for (const t of ["yes", "Y", "ok", "approve", "👍", "Yes please"]) assert.equal(decision(t), true, t);
  for (const t of ["no", "N", "reject", "block", "👎", "nope"]) assert.equal(decision(t), false, t);
  assert.equal(decision("maybe later"), null);
});

test("validName: lowercase slug 2-32", () => {
  assert.ok(validName("priya-laptop"));
  assert.ok(!validName("a"));
  assert.ok(!validName("Priya"));
  assert.ok(!validName("x".repeat(33)));
  assert.ok(!validName("../etc"));
});

test("splitKey: <name>.<secret>", () => {
  assert.deepEqual(splitKey("Bearer sonata.abc123"), { name: "sonata", secret: "abc123" });
  assert.equal(splitKey("Bearer abc123"), null);
  assert.equal(splitKey(null), null);
  assert.equal(splitKey("Bearer Bad.x"), null);
});
