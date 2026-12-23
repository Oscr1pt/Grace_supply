import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("cash management is an explicit employee permission and is not granted by default", () => {
  const auth = read("../src/lib/auth.tsx");
  assert.match(auth, /\{\s*key:\s*"cash",\s*label:\s*"Caja"\s*\}/);
  assert.match(auth, /DEFAULT_EMPLOYEE_PERMISSIONS:\s*Permission\[\]\s*=\s*\["sales"\]/);
});

test("cash control defaults off and the admin settings UI persists only an explicit toggle", () => {
  const settings = read("../src/lib/settings.ts");
  const page = read("../src/routes/_app/settings.tsx");
  assert.match(settings, /cashControlEnabled:\s*false/);
  assert.match(page, /checked=\{settings\.cashControlEnabled === true\}/);
  assert.match(page, /setSettings\(\{\s*cashControlEnabled:\s*enabled\s*\}\)/);
});
