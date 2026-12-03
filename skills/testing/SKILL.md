---
name: testing
description: Use this skill to design, write, review, or prune automated software tests, including agent-generated tests, regression tests, coverage gaps, and unit, integration, contract, or end-to-end suites.
---

# Testing

- DO read and follow `AGENTS.md`. Inspect the change, supported entry points, callers, existing tests, and test commands before proposing cases.
- For a review or coverage audit, DO report missing and redundant cases without editing files.
- For implementation, DO add or revise the smallest set of cases that detects the important failures. Preserve distinct safeguards when consolidating or deleting tests.
- DO derive expected behavior from acceptance criteria, documented contracts, agreed examples, or incident evidence. Trace existing tests and current code for context. Flag product decisions the evidence leaves open.
- DO rank cases by impact, credible failure modes, and the strength of existing protection. Use line and branch coverage to find unexplored code. Track user scenarios separately.

## Cases to investigate

- TEST business rules, invariants, and outcomes that users or callers depend on. Assert the resulting value, persisted state, or external effect. For a rejected operation, check that protected state stays intact where relevant.
- TEST materially different roles, ownership, account states, and entry points. Include representative allowed and denied cases. Use a decision table when multiple conditions change the result.
- TEST limits just below, at, and just above the boundary where applicable. Sample distinct input classes such as valid, omitted, empty, malformed, or previously stored values when their behavior differs.
- TEST state transitions, including attempts from invalid states. Cover repeated requests, interrupted operations, retries, or concurrent changes when they can change the outcome.
- TEST real boundaries where failures matter. Exercise representative persistence, serialization, migration, transaction, or dependency behavior at the integration or contract level.
- TEST a small set of critical end-to-end journeys. Vary user roles, system states, and failure paths when they produce different user-visible outcomes. Assert completion or recovery, including what survives a reload when persistence matters.
- TEST known regressions using the input, state, and entry point that exposed the bug. Prefer the lowest layer that can reproduce it faithfully.

## Cases to skip or consolidate

- SKIP trivial getters, setters, constructors, forwarding methods, and framework behavior unless they enforce a meaningful contract such as validation, a default, or serialization.
- REMOVE assertions that only echo stubbed responses, recompute the result using the production logic under test, or pass without observing the claimed outcome.
- AVOID asserting private helper calls, incidental ordering, exact call counts, broad snapshots, or message wording unless those details are part of the contract. Assert interaction when the side effect itself matters, such as delivering a notification once.
- AVOID repeating the same input class or replaying an entire rule matrix at every layer. Keep higher-level cases that add evidence about wiring, persistence, or a user journey.
- AVOID relying solely on status codes, truthiness, or the absence of exceptions when a stronger observable outcome is available. Keep lightweight smoke checks where basic availability is the goal.
- PREFER small, readable fixtures and realistic dependencies where practical. Use doubles to control relevant conditions. Control time and randomness. Use deterministic synchronization for asynchronous behavior.

## Verification

- DO name the plausible regression each new or revised test would catch and identify the assertion that catches it.
- For a bug fix, DO run the test against the previous behavior when feasible and confirm it fails for the expected reason. Run it again with the fix. For a new rule with a weak or uncertain assertion, consider temporarily breaking the behavior in an isolated working copy and checking that the test fails for the expected reason. Restore the temporary change.
- DO run the focused tests and relevant surrounding suite. Report what ran and any baseline failures or verification gaps. Keep intended expectations intact when tests expose a bug.

## Reporting findings

- **Location** — Current file and line, entry point, or affected workflow.
- **Behavior and risk** — Expected outcome, evidence for it, and a plausible failure the suite could miss.
- **Existing protection** — What the suite already proves and where the gap or overlap lies.
- **Smallest useful change** — Scenario, test level, and observable assertion. For removals, identify the coverage that already protects the behavior.
- **Verification** — Commands and results, including whether the case failed against the old or deliberately broken behavior when checked.