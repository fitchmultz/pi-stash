const exceptionId = /^QX-[A-Z0-9-]+:\s+\S/u;
const policyRule = "repo-policy/documented-disables";

/** @type {import("@oxlint/plugins").Plugin} */
const plugin = {
  meta: { name: "repo-policy" },
  rules: {
    "documented-disables": {
      create(context) {
        return {
          Program() {
            const { directives, problems } = context.sourceCode.getDisableDirectives();
            for (const problem of problems) {
              throw new Error(`${problem.message} (${context.filename})`);
            }
            for (const { type, node, value, justification } of directives) {
              const rules = value
                .split(",")
                .map((rule) => rule.trim())
                .filter(Boolean);
              // These directives could suppress the diagnostic from this rule itself.
              if (rules.length === 0 || rules.includes(policyRule)) {
                throw new Error(`Blanket or self-targeted lint directive in ${context.filename}`);
              }
              if (
                type !== "disable-next-line" ||
                !/^\s*oxlint-disable-next-line\b/u.test(node.value) ||
                node.loc.start.line !== node.loc.end.line ||
                rules.length !== 1
              ) {
                context.report({
                  node,
                  message: "Use a single-line oxlint-disable-next-line directive for one rule.",
                });
              } else if (!exceptionId.test(justification.trim())) {
                context.report({
                  node,
                  message:
                    "Lint directives must cite a recorded exception (for example, -- QX-001: reason).",
                });
              }
            }
          },
        };
      },
    },
  },
};

export default plugin;
