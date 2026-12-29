// When the site menu asks the API about admin status.
// Runs on Node's built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAdminMenuCheck } from "../../src/lib/admin-menu.ts";

function setup(initialUser, answers = [true]) {
  const state = { user: initialUser, calls: 0, shown: false };
  const check = createAdminMenuCheck({
    currentUserId: async () => state.user,
    fetchIsAdmin: async () => {
      const a = answers[Math.min(state.calls, answers.length - 1)];
      state.calls += 1;
      return a;
    },
    reveal: () => {
      state.shown = true;
    },
    hide: () => {
      state.shown = false;
    },
  });
  return { state, check };
}

test("a renewed session causes no new call", async () => {
  const { state, check } = setup("user_1");
  await check();
  await check();
  await check();
  assert.equal(state.calls, 1);
  assert.equal(state.shown, true);
});

test("a different person signing in asks again", async () => {
  const { state, check } = setup("user_1", [true, false]);
  await check();
  state.user = "user_2";
  await check();
  assert.equal(state.calls, 2);
  assert.equal(state.shown, false);
});

test("signing out hides the links and the next sign-in asks again", async () => {
  const { state, check } = setup("user_1");
  await check();
  state.user = null;
  await check();
  assert.equal(state.shown, false);
  state.user = "user_1";
  await check();
  assert.equal(state.calls, 2);
  assert.equal(state.shown, true);
});

test("a slow sign-in with no answer yet is retried and then revealed", async () => {
  const { state, check } = setup("user_1", [null, true]);
  await check();
  assert.equal(state.shown, false);
  await check();
  assert.equal(state.calls, 2);
  assert.equal(state.shown, true);
});

test("events during a pending call do not start another", async () => {
  const { state, check } = setup("user_1");
  await Promise.all([check(), check()]);
  assert.equal(state.calls, 1);
});
