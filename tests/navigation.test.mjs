import test from "node:test";
import assert from "node:assert/strict";
import { initialView } from "../dist/navigation.js";
test("first-day help is default, deep links take priority and later days resume shop", () => {
  assert.equal(initialView(1, ""), "help");
  assert.equal(initialView(1, "#invalid"), "help");
  for (const name of ["shop", "help", "analytics", "learning"])
    assert.equal(initialView(1, "#" + name), name);
  assert.equal(initialView(2, ""), "shop");
  assert.equal(initialView(100, "#invalid"), "shop");
  assert.equal(initialView(3, "#help"), "help");
});
