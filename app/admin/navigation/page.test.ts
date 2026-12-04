import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("admin navigation page enforces requireAdminSession before rendering the editor", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");
  const authCall = source.indexOf("await requireAdminSession()");
  const editorRender = source.indexOf("<NavigationEditor");

  assert.match(source, /import \{ requireAdminSession \} from ['"]@\/lib\/auth\/server['"]/);
  assert.ok(authCall !== -1, "page must call await requireAdminSession()");
  assert.ok(editorRender !== -1, "page must render NavigationEditor");
  assert.ok(authCall < editorRender, "requireAdminSession must run before rendering NavigationEditor");
});
