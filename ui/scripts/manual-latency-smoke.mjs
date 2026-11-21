// Usage: run the built UI on CAGE_UI_URL, then node ui/scripts/manual-latency-smoke.mjs.
import assert from "node:assert/strict";
import { createWorkbench } from "./workbench-fixture.mjs";

let calls = 0;
let selected = "node-a";
const { page, browser, errors } = await createWorkbench({
  beforeNavigate: async (page, state) => {
    state.status.vm_running = state.status.ready = true;
    await page.clock.install();
    await page.route("**/api/proxy", route => route.fulfill({
      json: { active: true, running: true, selected, revision: selected, sources: [] },
    }));
    await page.route("**/api/proxy/delay", async route => {
      calls++;
      assert.equal(route.request().postDataJSON().node_id, selected);
      if (calls === 2) selected = "node-b";
      if (calls <= 2) await route.fulfill({ json: { delay: 252 } });
      // The third request stays unresolved until the UI deadline expires.
    });
  },
});
try {
  const button = page.locator(".status-latency");
  await page.getByRole("button", { name: "网络延迟：测延迟", exact: true }).waitFor();
  await page.clock.fastForward(61000);
  assert.equal(calls, 0);
  await button.click();
  await button.getByText("252 ms").waitFor();
  await page.clock.fastForward(61000);
  assert.equal(calls, 1);
  assert.equal(await button.innerText(), "252 ms");
  await button.click();
  await button.getByText("测延迟", { exact: true }).waitFor();
  assert.equal(calls, 2);
  await Promise.all([page.waitForRequest("**/api/proxy/delay"), button.click()]);
  assert.equal(await button.isDisabled(), true);
  await page.clock.fastForward(10001);
  await button.getByText("测速超时").waitFor();
  await page.clock.fastForward(61000);
  assert.equal(calls, 3);
  assert.deepEqual(errors, []);
  console.log("Manual latency: idle, success, stale selection and timeout passed");
} finally {
  await browser.close();
}
