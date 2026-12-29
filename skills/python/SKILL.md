---
name: python
description: Use when implementing, debugging, or reviewing Python code, tests, APIs, scripts, and tooling.
---

# Python

- AVOID renaming imports.
- DO use clear domain names.
- PREFER single-word Python filenames.
- DO use exceptions for genuine errors.
- AVOID unnecessary `try`/`except` blocks.
- PREFER the simplest correct implementation.
- AVOID features needed only for hypothetical future use.
- PREFER idiomatic Python and readability over efficiency.
- DO use `Protocol` for behavioral interfaces and dependency contracts.
- PREFER namespaced module APIs to importing many related functions directly.
- DO represent application state with typed models, enums, or structured objects.
- DO declare `response_model` on FastAPI routes and let FastAPI validate responses.
- DO use `collections.abc.Sequence` instead of `list` for read-only query result return types.
- DO construct class instances in separate, multi-line assignments before invoking their methods.
- DO store asynchronous query results in a named variable before calling `.all()`, `.one_or_none()`, or similar result methods.

## Module structure

```text
src/
└── settings.py   # Configuration
tests/
main.py
pyproject.toml
```

- DO follow the existing project layout.
- AVOID single-use constants that add no domain meaning.
- DO keep responsibilities focused and related behavior together.
- PREFER explicit duplication over local helpers when it makes lifecycle code clearer.
- PREFER explicit loops when comprehension arguments depend on earlier walrus assignments.
- AVOID module-level docstrings, except functional CLI help and generated migration headers.
- PREFER standard-library facilities or established libraries over handwritten implementations.
- AVOID unnecessary intermediate lists when consumers accept iterables; preserve evaluation semantics.
- AVOID forwarding wrappers, empty subclasses, and borrowed-client-only classes without meaningful boundaries.

## Validation and API responses

- DO validate inputs and types at system boundaries.
- DO return API payloads directly rather than generic success envelopes, unless a protocol requires them.
- AVOID reconstructing response models solely to repeat FastAPI response validation; preserve intentional transformations and custom validation.

## Database queries

- PREFER generators for single-use SQLAlchemy `.in_()` inputs.
- AVOID redundant `list(result.all())` copies when a sequence is sufficient.
- PREFER scalar query APIs for single-selection queries; preserve cardinality checks and null handling.
- DO review immediate post-commit refreshes; retain those required for expiration, generated values, or relationships.
- AVOID loading complete rows solely to check existence, counts, or thresholds; preserve locking and transaction semantics.
- DO iterate buffered query results directly when `.all()` serves only a loop; preserve streaming behavior and reused materializations.

## Testing and verification

- DO review the changes for further simplification after verification.
- PREFER real implementations; mock external boundaries rather than business logic.
- AVOID single-case pytest parametrization unless it provides fixture or collection behavior.
- DO test observable behavior with deterministic expectations, not duplicated production logic.
- DO run configured formatting, linting, type checking, and relevant existing tests. Report checks actually run and any failures or limitations.

## Libraries

PREFER the usage of:
- FastAPI
- Pydantic
- Pydantic-Settings
- SqlModel
- Alembic
- HTTPX2
- Pytest
- Pytest-asyncio

## Ruff rules

- DO keep sequential steps together. Extract helpers for reuse or a distinct responsibility, not just to satisfy complexity limits.
- DON'T redeclare a TOML table or key. If a project already customizes a shared table, preserve its settings and flag the conflict.
- DO keep shared defaults between the markers below in `pyproject.toml`. Preserve project-specific settings outside the block when updating it.

```toml
# BEGIN openconfig:ruff
[tool.ruff]
line-length = 140

[tool.ruff.lint]
preview = true
select = ["ALL"]
ignore = [
    # Intentional: no per-file copyright notices or module/package docstrings.
    "missing-copyright-notice", "undocumented-public-module", "undocumented-public-package",
]

[tool.ruff.lint.per-file-ignores]
# Pytest rewrites assertions for detailed failures. Keep expected numbers inline.
"tests/**/test_*.py" = ["assert", "magic-value-comparison"]

[tool.ruff.lint.mccabe]
max-complexity = 15

[tool.ruff.lint.pylint]
max-branches = 18
max-statements = 75
max-locals = 20
max-returns = 8

[tool.ruff.lint.flake8-tidy-imports]
ban-relative-imports = "all"

[tool.ruff.lint.isort]
no-sections = true
length-sort = true
# END openconfig:ruff
```
