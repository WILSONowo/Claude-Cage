import assert from "node:assert/strict";
import test from "node:test";
import { newTerminalKind } from "./terminal-launch.mjs";

test("terminal launch reads the current account registry on each click", async () => {
  let accounts = [{ enabled: false, status: "ready" }, { enabled: true, status: "signed_out" }];
  const read = async () => ({ accounts });
  assert.equal(await newTerminalKind("claude", "", read), "claude-login");
  accounts[0].enabled = true;
  assert.equal(await newTerminalKind("claude", "claude", read), "claude");
  accounts = [];
  assert.equal(await newTerminalKind("claude", "claude", read), "claude");
  await assert.rejects(newTerminalKind("claude", "", async () => ({})), /账号列表/);
});

test("custom commands, shell and explicit login keep their own account flow", async () => {
  const unexpected = () => assert.fail("unexpected account fetch");
  for (const kind of ["shell", "claude-login"]) assert.equal(await newTerminalKind(kind, "", unexpected), kind);
  assert.equal(await newTerminalKind("claude", "ccs project", unexpected), "claude");
});
