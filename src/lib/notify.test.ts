import { test } from "node:test";
import assert from "node:assert/strict";
import { agentFor, clip } from "./notify.ts";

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
