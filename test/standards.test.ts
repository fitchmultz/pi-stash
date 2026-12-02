import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test as nodeTest } from "node:test";

const root = resolve(import.meta.dirname, "..");

nodeTest("the configured directive policy accepts documented sites and rejects bypasses", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-stash-directives-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.mjs");
  const cases = [
    {
      directive: "// oxlint-disable-next-line eslint/no-debugger -- QX-TEST: fixture reason",
      diagnostic: null,
    },
    {
      directive: "// oxlint-disable-next-line eslint/no-debugger",
      diagnostic: /must cite a recorded exception/,
    },
    {
      directive: "// oxlint-disable eslint/no-debugger -- QX-TEST: fixture reason",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      directive: "// eslint-disable-next-line eslint/no-debugger -- QX-TEST: fixture reason",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      directive:
        "// oxlint-disable-next-line eslint/no-debugger, eslint/no-var -- QX-TEST: fixture reason",
      diagnostic: /single-line oxlint-disable-next-line/,
    },
    {
      directive: "// oxlint-disable-next-line -- QX-TEST: fixture reason",
      diagnostic: /Blanket or self-targeted lint directive/,
    },
    {
      directive: "// oxlint-disable-next-line repo-policy/documented-disables",
      diagnostic: /Blanket or self-targeted lint directive/,
    },
    {
      directive: "/* oxlint-disable-line eslint/no-debugger\n -- QX-TEST: fixture reason */",
      diagnostic: /disable-line.*single line|disable-line.*multiple lines/,
    },
  ];
  for (const { directive, diagnostic } of cases) {
    writeFileSync(file, `${directive}\ndebugger;\n`);
    const result = spawnSync(
      join(root, "node_modules/.bin/oxlint"),
      ["-c", join(root, ".oxlintrc.json"), "--deny-warnings", file],
      { cwd: root, encoding: "utf8" },
    );
    const output = result.stdout + result.stderr;
    if (diagnostic === null) {
      assert.equal(result.status, 0, output);
    } else {
      assert.equal(result.status, 1, output);
      assert.match(output, diagnostic);
    }
  }
});

nodeTest("the coverage gate reports omitted source, tool failures, and nested configs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-stash-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(
    join(dir, "tsconfig.json"),
    '{ "compilerOptions": { "allowJs": true, "noEmit": true }, "include": ["scripts/*.mjs"] }\n',
  );
  mkdirSync(join(dir, "scripts"));
  const script = join(dir, "scripts/check-coverage.mjs");
  copyFileSync(join(root, "scripts/check-coverage.mjs"), script);
  const options = { cwd: dir, encoding: "utf8" } as const;
  const format = spawnSync(join(root, "node_modules/.bin/oxfmt"), ["--write", "."], options);
  assert.equal(format.status, 0, format.stderr);
  const passing = spawnSync(process.execPath, [script], options);
  assert.equal(passing.status, 0, passing.stdout + passing.stderr);

  writeFileSync(join(dir, "omitted.ts"), "export const omitted = true;\n");
  const failing = spawnSync(process.execPath, [script], options);
  assert.equal(failing.status, 1, failing.stdout + failing.stderr);
  assert.match(failing.stderr, /compiler coverage: omitted\.ts is not in tsc --listFilesOnly/);

  writeFileSync(join(dir, "omitted.ts"), "export   const omitted=true;\n");
  const unformatted = spawnSync(process.execPath, [script], options);
  assert.equal(unformatted.status, 1, unformatted.stdout + unformatted.stderr);
  assert.match(unformatted.stderr, /coverage: FAIL format coverage: oxfmt --check \. failed/);

  rmSync(join(dir, "omitted.ts"));
  writeFileSync(join(dir, ".gitignore"), "node_modules/\nscripts/.oxlintrc.json\n");
  writeFileSync(join(dir, "scripts/.oxlintrc.json"), "{}\n");
  const shadowed = spawnSync(process.execPath, [script], options);
  assert.equal(shadowed.status, 1, shadowed.stdout + shadowed.stderr);
  assert.match(
    shadowed.stderr,
    /nested configs would shadow the root policy: scripts\/\.oxlintrc\.json/,
  );

  writeFileSync(join(dir, "tsconfig.json"), "{\n");
  writeFileSync(join(dir, ".oxlintrc.json"), "{\n");
  const badConfig = spawnSync(process.execPath, [script], options);
  assert.equal(badConfig.status, 1, badConfig.stdout + badConfig.stderr);
  assert.match(badConfig.stderr, /coverage: FAIL compiler coverage: tsc --listFilesOnly failed/);
  assert.match(badConfig.stderr, /coverage: FAIL lint coverage: oxlint --debug=files \. failed/);
  assert.doesNotMatch(badConfig.stderr, /Error: Command failed/);
});
