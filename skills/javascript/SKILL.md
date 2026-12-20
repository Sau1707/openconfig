---
name: javascript
description: Use for JavaScript and TypeScript implementation, debugging, review, and Bun tooling, including bunfig.toml, linting, formatting, testing, and builds.
---

## Bun

- DO use Bun by default for new JavaScript and TypeScript projects.
- DO respect existing runtime requirements, lockfiles, and project scripts.
- DO use `bun install`, `bun add`, and `bun add -d` to manage dependencies.
- PREFER `bun test`, `bun build`, `bun lint`, and `bun fmt` over separate tools.
- DO run project scripts with `bun run <script>` and package binaries with `bunx`.
- DO keep Bun-specific APIs out of browser code and libraries that support other runtimes.

## Bun configuration

Start with this `bunfig.toml` for Bun 1.5 or later:

```toml
[fmt]
objectWrap = "collapse"
printWidth = 120
singleQuote = true
tabWidth = 4
trailingComma = "none"

[lint]
typeAware = true

[lint.categories]
all = "error"
```

- DO keep all lint categories enabled.
- DO fix violations before adding exceptions.
- DON'T copy another project's list of disabled rules.
- DO scope exceptions to the affected files when possible.
- DO enable required opt-in rules explicitly. `all` covers categories and skips some `bun/` and `bun:test/` rules.

## Verification

- DO use `bun fmt --check` to verify formatting without rewriting files.
- DO run the project's lint, typecheck, test, and build scripts when available.
- DO use `bun lint --no-script --max-warnings 0` inside a `lint` script to avoid recursion.

## General guidelines

- PREFER explicit `async`/`await`.
- DO use clear domain terms and concise filenames.
- AVOID renaming imports unless it improves clarity.
- DO use concurrency only for independent operations.
- AVOID changing global runtime state unless unavoidable.
- PREFER `const`, early returns, and small readable functions.
- DO keep lookups and their immediate existence checks together.
- AVOID single-use helpers unless they clarify a meaningful boundary.
- PREFER precise types, discriminated unions, and `unknown` with narrowing.
- DO review the implementation for further simplification after verification.
- DO validate unknown values at their owning boundary; avoid repeated validation.
- DO add JSDoc to JavaScript functions; document TypeScript behavior when types are insufficient.

## React-specific guidelines

- DO extract components only for meaningful UI boundaries.
- DO inline simple, single-use prop types; name shared or complex types.
- DO derive values from existing state rather than storing duplicated state.
- DO keep pages simple and avoid unnecessary cards or decorative containers.
- DO use effects to synchronize with external systems, not compute derived values.
- DO keep component modules focused on components and types; separate shared hooks, contexts, and utilities, except supported framework exports.

## API guidelines

- DO declare response schemas where the framework supports them.
- DO return domain payloads directly; avoid reconstruction solely for validation.
- DO preserve cancellation and distinguish aborted operations from genuine failures.

## Libraries

PREFER the usage of:

- React & react-error-boundary
- Tailwindcss
- ReUI & Shadcn/ui
- Lucide React
- Tanstack
