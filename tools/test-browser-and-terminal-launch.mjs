// Usage: serve the built UI, set CAGE_UI_URL and CAGE_PLAYWRIGHT_MODULE, then run node tools/test-browser-and-terminal-launch.mjs.
// Verify browser dismissal and account refresh against the isolated workbench fixture.
import assert from "node:assert/strict";
import { createWorkbench } from "../ui/scripts/workbench-fixture.mjs";
let rejectActivate = false;
let eligible = true;
const { page, browser, errors } = await createWorkbench({
  waitForReady: false,
  beforeNavigate: async (page, state) => {
    state.status.ready = state.status.vm_running = true;
    state.tabs = [
      {
        id: "web-1",
        title: "Test page",
        kind: "web",
        url: "https://example.test/",
      },
    ];
    state.active = "web-1";
    await page.route("**/api/claude-accounts", (route) =>
      route.fulfill({
        json: {
          accounts: [{ id: "fixture", enabled: eligible, status: "ready" }],
        },
      }),
    );
    await page.route("**/api/browser/tabs", (route) =>
      rejectActivate
        ? route.fulfill({ status: 503, json: { error: "fixture disconnect" } })
        : route.fallback(),
    );
    await page.route("**/api/browser/activate", (route) =>
      rejectActivate
        ? route.fulfill({ status: 503, json: { error: "fixture disconnect" } })
        : route.fulfill({ json: {} }),
    );
  },
});
try {
  page.setDefaultTimeout(7000);
  const open = page.getByRole("button", { name: "打开浏览器", exact: true });
  await open.click();
  const close = page.getByRole("button", { name: "关闭浏览器", exact: true });
  await close.click();
  rejectActivate = true;
  await open.click();
  const banner = page
    .locator(".connection-banner")
    .filter({ hasText: "浏览器连接中断" });
  await banner.waitFor();
  await close.click();
  await banner.waitFor({ state: "hidden" });
  rejectActivate = false;
  await open.click();
  await close.waitFor();
  assert.equal(await banner.count(), 0);
  await close.click();
  for (const expected of ["claude-login", "claude"]) {
    await page
      .getByRole("button", { name: /在 .* 新建终端/ })
      .first()
      .click();
    eligible = expected === "claude";
    const pending = page.waitForRequest(
      (r) =>
        r.method() === "POST" && new URL(r.url()).pathname === "/api/terminals",
    );
    await page.getByRole("menuitem", { name: "Claude 终端" }).click();
    assert.equal((await pending).postDataJSON().kind, expected);
  }
  assert.deepEqual(errors, []);
  console.log(
    "browser disconnect, dismiss, reopen; both late account states: PASS",
  );
} finally {
  await browser.close();
}
