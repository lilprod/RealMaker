import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkImports } from "./check-imports.mjs";
import { isAllowed } from "./check-licenses.mjs";

/** Lance le contrôle sur un dépôt temporaire décrit par { chemin: contenu }. */
function problems(files) {
  const base = mkdtempSync(join(tmpdir(), "imports-"));
  try {
    for (const name of [
      "packages/contracts",
      "packages/core",
      "packages/editor",
      "packages/ui",
      "apps/web",
      "fixtures",
      "tests",
    ])
      files[`${name}/package.json`] ??= JSON.stringify({ name: `@realmaker/${name.split("/").at(-1)}` });
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(base, path)), { recursive: true });
      writeFileSync(join(base, path), content);
    }
    return checkImports(base);
  } finally {
    rmSync(base, { recursive: true });
  }
}

test("imports permis", () => {
  assert.deepEqual(
    problems({
      "packages/core/src/a.ts": 'import { z } from "@realmaker/contracts";\nimport "./b.ts";\nimport "zod";',
      "packages/core/test/a.test.ts": 'import { x } from "@realmaker/fixtures";\nimport "../src/a.ts";',
      "packages/editor/src/a.tsx": 'import { Button } from "@realmaker/ui";',
      "apps/web/src/a.ts": 'import "@realmaker/core";\nconst e = await import("@realmaker/fixtures");',
      "tests/a.spec.ts": 'import "@realmaker/core";',
    }),
    [],
  );
});

for (const [title, path, content] of [
  ["module vers module", "packages/core/src/a.ts", 'import { a } from "@realmaker/ui";'],
  ["import sur plusieurs lignes", "packages/core/src/a.ts", 'import {\n  a,\n} from "@realmaker/ui";'],
  ["import de type", "packages/core/src/a.ts", 'import type { A } from "@realmaker/ui";'],
  ["import dynamique", "packages/core/src/a.ts", 'await import("@realmaker/ui");'],
  ["réexport", "packages/core/src/a.ts", 'export * from "@realmaker/ui";'],
  ["sous-chemin", "packages/core/src/a.ts", 'import "@realmaker/ui/button";'],
  ["chemin relatif sortant", "packages/core/src/a.ts", 'import "../../ui/src/index.ts";'],
  ["fixtures hors des tests", "packages/core/src/a.ts", 'import "@realmaker/fixtures";'],
  ["editor vers core hors des tests", "packages/editor/src/a.ts", 'import "@realmaker/core";'],
  ["ui vers editor", "packages/ui/src/a.ts", 'import "@realmaker/editor";'],
  ["contracts vers un module", "packages/contracts/src/a.ts", 'import "@realmaker/core";'],
  ["module vers application", "packages/core/src/a.ts", 'import "@realmaker/web";'],
  [
    "dépendance déclarée",
    "packages/core/package.json",
    '{"name":"@realmaker/core","dependencies":{"@realmaker/ui":"workspace:*"}}',
  ],
]) {
  test(`import refusé : ${title}`, () => assert.equal(problems({ [path]: content }).length, 1));
}

test("licences", () => {
  for (const license of ["MIT", "(MIT OR GPL-3.0)", "MIT AND ISC", "MPL-2.0"]) assert.ok(isAllowed(license), license);
  for (const license of ["GPL-3.0", "AGPL-3.0-only", "LGPL-2.1", "MIT AND GPL-2.0", "Unknown", ""])
    assert.ok(!isAllowed(license), license);
});
