import { test } from "node:test";
import assert from "node:assert/strict";
import { agentFor, clip, oldestPending, replyFrom } from "./notify.ts";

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

test("oldestPending is FIFO by numeric message id", () => {
  assert.equal(oldestPending(["pending/120.json", "pending/99.json", "pending/1000.json"]), 99);
  assert.equal(oldestPending([]), null);
  assert.equal(oldestPending(["pending/junk.json"]), null);
});
