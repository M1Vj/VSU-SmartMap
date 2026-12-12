// Exercise the real review component without login, network access or stored photos.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { CampusPhotoReview } from "./components/admin/campus-photo-review";
      createRoot(document.body.appendChild(document.createElement("main"))).render(<CampusPhotoReview />);
    `,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  define: { "process.env.NODE_ENV": '"production"', "process.env.__NEXT_IMAGE_OPTS": "undefined" },
  bundle: true, write: false, jsx: "automatic",
});
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const photo = { id: "test", angle: "side", facilityId: "pin", facilityName: "Library", source: "game", createdAt: "2026-01-01" };
  let status = "pending", outage = false, brokenReference = false;
  const actions = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://127.0.0.1") return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    if (url.pathname === "/api/campus-photos") return route.fulfill({ status: outage ? 503 : 200, json: { photos: [{ id: "reference", angle: "back" }] } });
    if (url.pathname === "/api/campus-photos/reference" && brokenReference) return route.fulfill({ status: 404 });
    if (url.pathname === "/api/campus-photos/test" || url.pathname === "/api/campus-photos/reference") {
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>' });
    }
    if (url.pathname !== "/api/admin/campus-photos") return route.abort();
    if (request.method() === "GET") {
      return route.fulfill({ json: { photos: status === url.searchParams.get("status") ? [photo] : [] } });
    }
    const body = request.postDataJSON();
    actions.push(body);
    if (body.action === "reject") {
      status = "cleanup";
      return route.fulfill({ status: 502, json: { cleanupPending: true } });
    }
    status = "done";
    return route.fulfill({ json: { ok: true } });
  });
  const open = async () => {
    await page.goto("http://127.0.0.1/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  const click = name => page.getByRole("button", { name }).click();
  await open();
  await click(/Library/);
  await page.getByRole("combobox").selectOption("Wrong pin");
  await click("Reject");
  await page.getByText(/Photo hidden.*Open Cleanup/).waitFor();
  await open();
  await click(/^Cleanup$/);
  await click("Retry cleanup");
  await page.getByText("No files awaiting cleanup.").waitFor();
  assert.deepEqual(actions, [
    { id: "test", action: "reject", reason: "Wrong pin" },
    { id: "test", action: "cleanup" },
  ]);
  status = "approved";
  outage = true;
  await open();
  await click(/^Approved$/);
  await click(/Library/);
  await page.getByRole("alert").waitFor();
  const reason = page.getByRole("combobox");
  assert.ok(await reason.isEnabled(), "Removal must remain available during a gallery outage");
  await reason.selectOption("Privacy concern");
  await click(/^Remove$/);
  await page.getByText("Photo removed.").waitFor();
  assert.deepEqual(actions.at(-1), { id: "test", action: "remove", reason: "Privacy concern" });
  status = "pending";
  await open();
  await click(/Library/);
  await page.getByRole("alert").waitFor();
  assert.ok(await page.getByRole("checkbox").isDisabled());
  assert.ok(await page.getByRole("button", { name: /^Approve/ }).isDisabled());
  assert.ok(await reason.isEnabled());
  outage = false;
  brokenReference = true;
  await open();
  await click(/Library/);
  await page.getByRole("alert").waitFor();
  assert.ok(await page.getByRole("checkbox").isDisabled());
  assert.ok(await reason.isEnabled());
  brokenReference = false;
  await open();
  await click(/Library/);
  await page.getByRole("checkbox").check();
  await click(/^Approve$/);
  await page.getByText(/Photo approved/).waitFor();
  assert.deepEqual(actions.at(-1), { id: "test", action: "approve", confirmed: true });
  assert.deepEqual(errors, []);
  console.log("PASS missing reference blocks approval until restored, approval sends confirmation");
  console.log("PASS privacy removal available, approval held during reference outage");
  console.log("PASS review warning, reload, cleanup queue and retry with simulated HTTP responses");
} finally {
  await browser.close();
}
