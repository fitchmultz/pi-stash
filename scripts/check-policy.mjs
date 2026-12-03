import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadRecordedExceptions } from "./oxlint-suppressions-plugin.mjs";

const root = resolve(import.meta.dirname, "..");

const requiredPlugins = ["eslint", "typescript", "unicorn", "oxc", "import", "promise"];
const requiredCategories = ["correctness", "suspicious", "perf"];
const policyPlugin = "./scripts/oxlint-suppressions-plugin.mjs";
const policyRule = "repo-policy/documented-disables";
const allowedRootOffRules = new Set([
  "no-await-in-loop",
  "no-control-regex",
  "no-underscore-dangle",
  "require-await",
  "typescript/consistent-return",
  "typescript/prefer-readonly-parameter-types",
  "typescript/require-await",
  "typescript/strict-void-return",
  "unicorn/consistent-function-scoping",
  "unicorn/no-array-reverse",
  "unicorn/no-array-sort",
]);
const testAllowedOffRules = new Set(["max-lines"]);
const declarationAllowedOffRules = new Set(["complexity", "max-depth", "max-params", "max-lines"]);
const allowedNodeTestAliases = new Set(["nodeTest", "nodeIt", "nodeDescribe", "nodeSuite"]);
const requiredCompilerBooleans = {
  strict: true,
  noImplicitReturns: true,
  noFallthroughCasesInSwitch: true,
  noImplicitOverride: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noUncheckedSideEffectImports: true,
  forceConsistentCasingInFileNames: true,
  noCheck: false,
  noEmit: true,
  erasableSyntaxOnly: true,
  verbatimModuleSyntax: true,
  allowJs: true,
  checkJs: true,
};
const strictFamilyFlags = [
  "alwaysStrict",
  "noImplicitAny",
  "noImplicitThis",
  "strictBindCallApply",
  "strictBuiltinIteratorReturn",
  "strictFunctionTypes",
  "strictNullChecks",
  "strictPropertyInitialization",
  "useUnknownInCatchVariables",
];

/** @type {Record<string, unknown>} */
const requiredBaselineRules = {
  "array-callback-return": "error",
  "typescript/no-explicit-any": ["error", { fixToUnknown: false, ignoreRestArgs: false }],
  "typescript/no-non-null-assertion": "error",
  "typescript/no-unsafe-type-assertion": "error",
  "typescript/no-unnecessary-type-assertion": ["error", { checkLiteralConstAssertions: true }],
  "typescript/consistent-type-assertions": [
    "error",
    {
      assertionStyle: "as",
      objectLiteralTypeAssertions: "never",
      arrayLiteralTypeAssertions: "never",
    },
  ],
  "typescript/no-unsafe-argument": "error",
  "typescript/no-unsafe-assignment": "error",
  "typescript/no-unsafe-call": "error",
  "typescript/no-unsafe-member-access": "error",
  "typescript/no-unsafe-return": "error",
  "typescript/no-empty-object-type": "error",
  "typescript/no-unsafe-function-type": "error",
  "typescript/no-wrapper-object-types": "error",
  "typescript/no-invalid-void-type": [
    "error",
    { allowAsThisParameter: true, allowInGenericTypeArguments: true },
  ],
  "typescript/no-unnecessary-type-parameters": "error",
  "typescript/no-deprecated": "error",
  "typescript/no-duplicate-type-constituents": "error",
  "typescript/no-redundant-type-constituents": "error",
  "typescript/unbound-method": "error",
  "typescript/no-misused-spread": "error",
  "typescript/no-for-in-array": "error",
  "typescript/require-array-sort-compare": "error",
  "typescript/ban-ts-comment": [
    "error",
    { "ts-check": false, "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true },
  ],
  "typescript/strict-boolean-expressions": [
    "error",
    {
      allowAny: false,
      allowNullableBoolean: false,
      allowNullableEnum: false,
      allowNullableNumber: false,
      allowNullableObject: true,
      allowNullableString: false,
      allowNumber: false,
      allowString: false,
    },
  ],
  "typescript/no-unnecessary-condition": [
    "error",
    { checkTypePredicates: false, allowConstantLoopConditions: "only-allowed-literals" },
  ],
  "typescript/switch-exhaustiveness-check": [
    "error",
    { considerDefaultExhaustiveForUnions: false },
  ],
  eqeqeq: ["error", "always"],
  "no-implicit-coercion": "error",
  "typescript/restrict-plus-operands": [
    "error",
    {
      allowAny: false,
      allowBoolean: false,
      allowNullish: false,
      allowNumberAndString: false,
      allowRegExp: false,
      skipCompoundAssignments: false,
    },
  ],
  "typescript/restrict-template-expressions": [
    "error",
    {
      allowAny: false,
      allowArray: false,
      allowBoolean: true,
      allowNever: false,
      allowNullish: false,
      allowNumber: true,
      allowRegExp: false,
    },
  ],
  "typescript/no-base-to-string": ["error", { checkUnknown: false }],
  "typescript/no-floating-promises": [
    "error",
    {
      checkThenables: true,
      ignoreIIFE: false,
      ignoreVoid: false,
      allowForKnownSafeCalls: [],
      allowForKnownSafePromises: [],
    },
  ],
  "typescript/no-misused-promises": ["error", { checksConditionals: { flagUnions: "strict" } }],
  "typescript/await-thenable": "error",
  "typescript/return-await": ["error", "error-handling-correctness-only"],
  "typescript/no-confusing-void-expression": [
    "error",
    { ignoreArrowShorthand: true, ignoreVoidOperator: false, ignoreVoidReturningFunctions: false },
  ],
  "typescript/no-meaningless-void-operator": "error",
  "promise/always-return": ["error", { ignoreLastCallback: true, ignoreAssignmentVariable: [] }],
  "promise/catch-or-return": "error",
  "no-async-promise-executor": "error",
  "no-promise-executor-return": "error",
  "typescript/only-throw-error": [
    "error",
    { allowThrowingAny: false, allowThrowingUnknown: false, allowRethrowing: true },
  ],
  "typescript/use-unknown-in-catch-callback-variable": "error",
  "typescript/prefer-promise-reject-errors": [
    "error",
    { allowEmptyReject: false, allowThrowingAny: false, allowThrowingUnknown: true },
  ],
  "no-useless-catch": "error",
  "no-param-reassign": [
    "error",
    { props: true, ignorePropertyModificationsFor: [], ignorePropertyModificationsForRegex: [] },
  ],
  "typescript/prefer-readonly": "error",
  "typescript/explicit-module-boundary-types": "error",
  "typescript/method-signature-style": ["error", "property"],
  "typescript/consistent-type-imports": [
    "error",
    { prefer: "type-imports", fixStyle: "inline-type-imports", disallowTypeAnnotations: true },
  ],
  "typescript/consistent-type-exports": "error",
  "typescript/no-import-type-side-effects": "error",
  "import/no-cycle": [
    "error",
    { ignoreTypes: false, ignoreExternal: true, allowUnsafeDynamicCyclicDependency: false },
  ],
  "import/no-self-import": "error",
  "import/no-duplicates": ["error", { preferInline: true }],
  "import/no-mutable-exports": "error",
  curly: ["error", "all"],
  "no-var": "error",
  "prefer-const": "error",
  "no-nested-ternary": "error",
  "no-return-assign": ["error", "always"],
  "no-sequences": "error",
  "no-multi-assign": "error",
  "no-else-return": "error",
  "no-eval": "error",
  "no-implied-eval": "error",
  "no-new-func": "error",
  "no-with": "error",
  "no-debugger": "error",
  "no-empty": ["error", { allowEmptyCatch: false }],
  "no-empty-function": "error",
  "unicorn/no-useless-undefined": [
    "error",
    { checkArguments: false, checkArrowFunctionBody: false },
  ],
  "unicorn/no-abusive-eslint-disable": "error",
};

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {string} source
 * @param {number} start
 * @returns {number}
 */
function skipJsonString(source, start) {
  let index = start + 1;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === "\\") {
      index += 2;
    } else if (char === '"') {
      return index + 1;
    } else {
      index += 1;
    }
  }
  return index;
}

/**
 * @param {string} source
 * @param {number} start
 * @returns {number}
 */
function skipJsonComment(source, start) {
  const next = source.charAt(start + 1);
  if (next === "/") {
    const end = source.indexOf("\n", start + 2);
    return end < 0 ? source.length : end;
  }
  if (next === "*") {
    const end = source.indexOf("*/", start + 2);
    return end < 0 ? source.length : end + 2;
  }
  return -1;
}

/**
 * Return true when the comma at `start` is followed only by whitespace/comments and `}` or `]`.
 * @param {string} source
 * @param {number} start
 * @returns {boolean}
 */
function isTrailingComma(source, start) {
  let index = start + 1;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === " " || char === "\t" || char === "\r" || char === "\n") {
      index += 1;
      continue;
    }
    if (char === "/") {
      const commentEnd = skipJsonComment(source, index);
      if (commentEnd >= 0) {
        index = commentEnd;
        continue;
      }
    }
    return char === "}" || char === "]";
  }
  return false;
}

/**
 * Strip JSONC line/block comments and trailing commas outside string literals.
 * @param {string} source
 * @returns {string}
 */
function stripJsonc(source) {
  /** @type {string[]} */
  const chunks = [];
  let index = 0;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === '"') {
      const end = skipJsonString(source, index);
      chunks.push(source.slice(index, end));
      index = end;
      continue;
    }
    if (char === "/") {
      const commentEnd = skipJsonComment(source, index);
      if (commentEnd >= 0) {
        index = commentEnd;
        continue;
      }
    }
    if (char === "," && isTrailingComma(source, index)) {
      index += 1;
      continue;
    }
    chunks.push(char);
    index += 1;
  }
  return chunks.join("");
}

/**
 * @param {string} source
 * @returns {unknown}
 */
export function parseJsonc(source) {
  return JSON.parse(stripJsonc(source));
}

/**
 * @param {string} relPath
 * @param {string[]} failures
 * @returns {Record<string, unknown> | null}
 */
function readJsonObject(relPath, failures) {
  const fullPath = join(root, relPath);
  if (!existsSync(fullPath)) {
    failures.push(`missing required config: ${relPath}`);
    return null;
  }
  try {
    /** @type {unknown} */
    const parsed = parseJsonc(readFileSync(fullPath, "utf8"));
    if (!isRecord(parsed)) {
      failures.push(`${relPath} must contain a JSON object`);
      return null;
    }
    return parsed;
  } catch (error) {
    failures.push(`${relPath}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * @param {unknown} entry
 * @returns {string | undefined}
 */
function ruleSeverity(entry) {
  if (typeof entry === "string") {
    return entry;
  }
  return Array.isArray(entry) && typeof entry[0] === "string" ? entry[0] : undefined;
}

/**
 * @param {unknown} entry
 * @returns {Record<string, unknown> | undefined}
 */
function ruleOptions(entry) {
  return Array.isArray(entry) && isRecord(entry[1]) ? entry[1] : undefined;
}

/**
 * @param {Record<string, unknown>} rules
 * @param {string} name
 * @param {number} maxAllowed
 * @param {string} scope
 * @returns {string | null}
 */
function checkMaxLimit(rules, name, maxAllowed, scope) {
  const entry = rules[name];
  if (entry === undefined) {
    return scope === "root" ? `${scope}: missing ${name}` : null;
  }
  const options = ruleOptions(entry);
  const max = options?.max;
  if (ruleSeverity(entry) !== "error" || typeof max !== "number" || max > maxAllowed) {
    return `${scope}: ${name} must be error with max <= ${maxAllowed}`;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} rules
 * @param {string} scope
 * @param {number} maxComplexity
 * @param {number} maxDepth
 * @returns {string[]}
 */
function checkStructural(rules, scope, maxComplexity, maxDepth) {
  /** @type {string[]} */
  const failures = [];
  const complexityErr = checkMaxLimit(rules, "complexity", maxComplexity, scope);
  if (complexityErr !== null) {
    failures.push(complexityErr);
  } else if (
    rules.complexity !== undefined &&
    ruleOptions(rules.complexity)?.variant !== "modified"
  ) {
    failures.push(`${scope}: complexity must keep variant: modified`);
  }
  const depthErr = checkMaxLimit(rules, "max-depth", maxDepth, scope);
  if (depthErr !== null) {
    failures.push(depthErr);
  }
  return failures;
}

/**
 * @param {Record<string, unknown>} rules
 * @param {string} scope
 * @returns {string[]}
 */
function checkRootStructural(rules, scope) {
  const failures = checkStructural(rules, scope, 10, 3);
  const paramsErr = checkMaxLimit(rules, "max-params", 4, scope);
  if (paramsErr !== null) {
    failures.push(paramsErr);
  }
  const linesErr = checkMaxLimit(rules, "max-lines", 800, scope);
  if (linesErr !== null) {
    failures.push(linesErr);
  } else if (rules["max-lines"] !== undefined) {
    const lineOpts = ruleOptions(rules["max-lines"]);
    if (lineOpts?.skipBlankLines !== true || lineOpts.skipComments !== true) {
      failures.push(`${scope}: max-lines must keep skipBlankLines and skipComments enabled`);
    }
  }
  return failures;
}

/**
 * @param {unknown} first
 * @param {string} scope
 * @returns {string | null}
 */
function checkSafeCallEntry(first, scope) {
  if (
    !isRecord(first) ||
    first.from !== "package" ||
    first.package !== "node:test" ||
    !Array.isArray(first.name)
  ) {
    return `${scope}: typescript/no-floating-promises safe calls exceed node:test aliases`;
  }
  const allAllowed = first.name.every(
    (item) => typeof item === "string" && allowedNodeTestAliases.has(item),
  );
  return allAllowed
    ? null
    : `${scope}: typescript/no-floating-promises safe calls exceed node:test aliases`;
}

/**
 * @param {Record<string, unknown> | undefined} opts
 * @returns {boolean}
 */
function hasValidFloatingPromiseFlags(opts) {
  return (
    opts !== undefined &&
    opts.checkThenables === true &&
    opts.ignoreIIFE === false &&
    opts.ignoreVoid === false &&
    isDeepStrictEqual(opts.allowForKnownSafePromises, [])
  );
}

/**
 * @param {unknown} entry
 * @param {string} scope
 * @returns {string | null}
 */
function checkNodeTestFloatingPromises(entry, scope) {
  const opts = ruleOptions(entry);
  const safeCalls = opts?.allowForKnownSafeCalls;
  if (
    ruleSeverity(entry) !== "error" ||
    !hasValidFloatingPromiseFlags(opts) ||
    !Array.isArray(safeCalls) ||
    safeCalls.length > 1
  ) {
    return `${scope}: typescript/no-floating-promises options weakened`;
  }
  if (safeCalls.length === 0) {
    return null;
  }
  /** @type {unknown} */
  const first = safeCalls[0];
  return checkSafeCallEntry(first, scope);
}

/**
 * @param {unknown} entry
 * @param {string} scope
 * @returns {string | null}
 */
function checkTypeTestBanTsComment(entry, scope) {
  const opts = ruleOptions(entry);
  if (ruleSeverity(entry) !== "error" || opts === undefined) {
    return `${scope}: typescript/ban-ts-comment must stay error`;
  }
  const expectErr = opts["ts-expect-error"];
  const minDesc = opts.minimumDescriptionLength;
  const expectValid =
    expectErr === true ||
    (expectErr === "allow-with-description" && typeof minDesc === "number" && minDesc >= 10);
  if (!expectValid || opts["ts-ignore"] !== true || opts["ts-nocheck"] !== true) {
    return `${scope}: typescript/ban-ts-comment weakened`;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} rules
 * @param {Set<string>} allowedOff
 * @param {string} scope
 * @returns {string[]}
 */
function checkOffAndWarnRules(rules, allowedOff, scope) {
  /** @type {string[]} */
  const failures = [];
  for (const [name, entry] of Object.entries(rules)) {
    const severity = ruleSeverity(entry);
    if (severity === "warn") {
      failures.push(`${scope}: rule ${name} must not use warn`);
    } else if (severity === "off") {
      if (!allowedOff.has(name)) {
        failures.push(`${scope}: rule ${name} must not be turned off`);
      }
    } else if (severity !== "error") {
      failures.push(`${scope}: rule ${name} has invalid severity ${String(severity)}`);
    }
  }
  return failures;
}

/**
 * @param {Record<string, unknown>} config
 * @param {string[]} failures
 */
function checkOxlintPluginsAndCategories(config, failures) {
  const plugins = Array.isArray(config.plugins) ? config.plugins : [];
  for (const plugin of requiredPlugins) {
    if (!plugins.includes(plugin)) {
      failures.push(`.oxlintrc.json: missing base plugin ${plugin}`);
    }
  }
  const jsPlugins = Array.isArray(config.jsPlugins) ? config.jsPlugins : [];
  if (!jsPlugins.includes(policyPlugin)) {
    failures.push(`.oxlintrc.json: jsPlugins must include ${policyPlugin}`);
  }
  const categories = isRecord(config.categories) ? config.categories : {};
  for (const category of requiredCategories) {
    if (categories[category] !== "error") {
      failures.push(`.oxlintrc.json: category ${category} must be "error"`);
    }
  }
}

/**
 * @param {Record<string, unknown>} config
 * @param {string[]} failures
 */
function checkOxlintHeader(config, failures) {
  checkOxlintPluginsAndCategories(config, failures);
  const options = isRecord(config.options) ? config.options : {};
  if (
    options.typeAware !== true ||
    options.denyWarnings !== true ||
    options.reportUnusedDisableDirectives !== "error" ||
    options.respectEslintDisableDirectives !== false
  ) {
    failures.push(".oxlintrc.json: options must keep strict type-aware and directive defaults");
  }
  if ("ignorePatterns" in config) {
    failures.push(".oxlintrc.json: ignorePatterns must not exclude maintained files");
  }
}

/**
 * @param {Record<string, unknown>} override
 * @param {number} index
 * @returns {"declaration" | "type-test" | "test" | "production"}
 */
function classifyOverride(override, index) {
  const files = Array.isArray(override.files) ? override.files : [];
  if (files.length === 0 || !files.every((entry) => typeof entry === "string")) {
    throw new Error(`.oxlintrc.json: override[${index}] must specify string files`);
  }
  if (files.every((glob) => /\.d\.[cm]?ts$/u.test(glob))) {
    return "declaration";
  }
  if (files.every((glob) => /\.test-d\./u.test(glob))) {
    return "type-test";
  }
  if (
    files.every((glob) =>
      /(?:^|\/)(?:\*\.)?(?:test|spec)\.|(?:^|\/)(?:test|tests|__tests__)\//u.test(glob),
    )
  ) {
    return "test";
  }
  return "production";
}

/**
 * @param {"declaration" | "type-test" | "test" | "production"} kind
 * @returns {Set<string>}
 */
function allowedOffForKind(kind) {
  if (kind === "declaration") {
    return declarationAllowedOffRules;
  }
  if (kind === "test" || kind === "type-test") {
    return testAllowedOffRules;
  }
  return allowedRootOffRules;
}

/**
 * @param {string} name
 * @param {unknown} entry
 * @param {"declaration" | "type-test" | "test" | "production"} kind
 * @param {string} scope
 * @returns {string | null}
 */
function checkSingleOverrideRule(name, entry, kind, scope) {
  if (kind === "test" && name === "typescript/no-floating-promises") {
    return checkNodeTestFloatingPromises(entry, scope);
  }
  if (kind === "type-test" && name === "typescript/ban-ts-comment") {
    return checkTypeTestBanTsComment(entry, scope);
  }
  if (name in requiredBaselineRules && !isDeepStrictEqual(entry, requiredBaselineRules[name])) {
    return `${scope}: rule ${name} weakened below Appendix A baseline`;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} rules
 * @param {"declaration" | "type-test" | "test" | "production"} kind
 * @param {string} scope
 * @returns {string[]}
 */
function checkOverrideRules(rules, kind, scope) {
  const failures = checkOffAndWarnRules(rules, allowedOffForKind(kind), scope);
  if (kind === "test" || kind === "type-test") {
    failures.push(...checkStructural(rules, scope, 15, 4));
    const paramsErr = checkMaxLimit(rules, "max-params", 6, scope);
    if (paramsErr !== null) {
      failures.push(paramsErr);
    }
  } else if (kind === "production") {
    failures.push(...checkRootStructural(rules, scope));
  }
  for (const [name, entry] of Object.entries(rules)) {
    const err = checkSingleOverrideRule(name, entry, kind, scope);
    if (err !== null) {
      failures.push(err);
    }
  }
  return failures;
}

/**
 * @param {Record<string, unknown>} config
 * @param {string[]} failures
 */
function checkOxlintConfig(config, failures) {
  checkOxlintHeader(config, failures);
  const rules = isRecord(config.rules) ? config.rules : {};
  if (ruleSeverity(rules[policyRule]) !== "error") {
    failures.push(`.oxlintrc.json: ${policyRule} must be enabled at error`);
  }
  for (const [name, expected] of Object.entries(requiredBaselineRules)) {
    if (!isDeepStrictEqual(rules[name], expected)) {
      failures.push(`.oxlintrc.json: rule ${name} violates Appendix A baseline`);
    }
  }
  failures.push(
    ...checkRootStructural(rules, "root"),
    ...checkOffAndWarnRules(rules, allowedRootOffRules, "root"),
  );

  const overrides = Array.isArray(config.overrides) ? config.overrides : [];
  for (const [index, override] of overrides.entries()) {
    if (!isRecord(override)) {
      failures.push(`.oxlintrc.json: override[${index}] must be an object`);
      continue;
    }
    if ("jsPlugins" in override) {
      failures.push(`.oxlintrc.json: override[${index}] must not override jsPlugins`);
    }
    const kind = classifyOverride(override, index);
    if (isRecord(override.rules)) {
      failures.push(...checkOverrideRules(override.rules, kind, `override[${index}]`));
    }
  }
}

/**
 * @param {Record<string, unknown>} config
 * @param {string[]} failures
 */
function checkOxfmtConfig(config, failures) {
  if (existsSync(join(root, ".oxfmtignore"))) {
    failures.push(".oxfmtignore must not exist; exclude generated files in .oxfmtrc.json");
  }
  if (config.endOfLine !== "lf") {
    failures.push('.oxfmtrc.json: endOfLine must be "lf"');
  }
  if (config.insertFinalNewline !== true) {
    failures.push(".oxfmtrc.json: insertFinalNewline must be true");
  }
  if (config.sortPackageJson === false) {
    failures.push(".oxfmtrc.json: sortPackageJson must not be disabled");
  }
}

/**
 * @param {string[]} failures
 */
function checkTsConfig(failures) {
  const tsc = join(root, "node_modules", ".bin", "tsc");
  const shown = spawnSync(tsc, ["--showConfig"], { cwd: root, encoding: "utf8" });
  if (shown.status !== 0) {
    failures.push(`tsconfig.json: tsc --showConfig failed\n${shown.stderr}${shown.stdout}`);
    return;
  }
  /** @type {unknown} */
  const parsed = JSON.parse(shown.stdout);
  const compilerOptions =
    isRecord(parsed) && isRecord(parsed.compilerOptions) ? parsed.compilerOptions : null;
  if (compilerOptions === null) {
    failures.push("tsconfig.json: invalid tsc --showConfig output");
    return;
  }
  for (const [key, expected] of Object.entries(requiredCompilerBooleans)) {
    if (compilerOptions[key] !== expected) {
      failures.push(`tsconfig.json: compilerOptions.${key} must be ${String(expected)}`);
    }
  }
  for (const flag of strictFamilyFlags) {
    if (compilerOptions[flag] === false) {
      failures.push(`tsconfig.json: compilerOptions.${flag} must not be false`);
    }
  }
}

/**
 * @param {string[]} failures
 */
function checkRecordedExceptions(failures) {
  let recorded;
  try {
    recorded = loadRecordedExceptions(root);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    return;
  }
  for (const [id, entry] of recorded) {
    for (const relFile of entry.files) {
      const fullPath = join(root, relFile);
      if (!existsSync(fullPath)) {
        failures.push(`docs/code-quality.md: ${id} references missing file ${relFile}`);
        continue;
      }
      const source = readFileSync(fullPath, "utf8");
      const pattern = new RegExp(`oxlint-disable-next-line\\s+${entry.rule}\\s+--\\s+${id}:`, "u");
      if (!pattern.test(source)) {
        failures.push(
          `docs/code-quality.md: ${id} (${entry.rule}) has no matching directive in ${relFile}`,
        );
      }
    }
  }
}

/** @type {string[]} */
const failures = [];
const oxlintConfig = readJsonObject(".oxlintrc.json", failures);
if (oxlintConfig !== null) {
  checkOxlintConfig(oxlintConfig, failures);
}
const oxfmtConfig = readJsonObject(".oxfmtrc.json", failures);
if (oxfmtConfig !== null) {
  checkOxfmtConfig(oxfmtConfig, failures);
}
checkTsConfig(failures);
checkRecordedExceptions(failures);

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`policy: FAIL ${failure}`);
  }
  process.exitCode = 1;
} else {
  console.log("policy: PASS (.oxlintrc.json, .oxfmtrc.json, tsconfig.json, docs/code-quality.md)");
}
