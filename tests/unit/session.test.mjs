// Signing in from a private page comes back to it. Runs on Node's built-in
// type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import { signInPath } from "../../src/lib/session.ts";

test("signInPath carries the whole address, its selections included", () => {
  const from = "https://wcs.example/notes?type=correction&with=A%20%26%20B";
  const path = signInPath(from);
  assert.equal(path.startsWith("/sign-in?redirect_url="), true);
  assert.equal(new URL(path, "https://wcs.example").searchParams.get("redirect_url"), from);
});
