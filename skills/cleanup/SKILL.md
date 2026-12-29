---
name: cleanup
description: Use this skill to identify and remove unnecessary complexity, duplication, and maintenance obligations in code, tests, and configuration.
---

# Cleanup

- DON'T fill reviews with collection or syntax rewrites for meaningful simplification requests.
- DO inspect and present candidates without editing files for a review, search for findings, or report.
- DO rank candidates by conceptual reduction, maintenance benefit, and evidence of safety, not line count.
- DO inspect for high-confidence simplifications that remove unnecessary concepts and maintenance work, not only lines of code.
- PREFER changes that remove a concept, state owner, contract, workflow step, or abstraction to changes that only shorten code.
- DO complete the requested or selected changes across affected callers and contracts, then verify them for implementation or refactoring.

### Patterns to investigate

- DO check whether a hook/controller and companion component always reconnect. Consider one workflow owner.
- DO check whether production needs parsers or facades with different contracts. Keep fixture conveniences in test helpers.
- DO check whether callers can use the established library's typed API instead of JSX marker parsing or forwarding classes.
- DO check whether a transactional obligation belongs in the operation that requires it. Preserve lock order and commit ownership.
- DO check whether callers prove that boolean combinations encode mutually exclusive business policies. Consider explicit business modes.
- DO check whether one scope can own HTTP clients, SQL connections, transactions, tunnels, and cleanup while collaborators use those resources.
- DO check whether removing a forwarding boundary clarifies operation lifetime and order. Preserve useful separation and avoid excessive nesting.
- DO check whether a value always comes from another authoritative field. Check external producers before removing the transmitted field or validation.
- DO check whether a validated model can pass through a service without unpacking and reconstructing an equivalent model. Keep server-owned fields excluded.
- DO check whether attempt-local state can use a component or operation lifetime instead of resets across multiple owners. Preserve retry drafts and closing effects.
- DO trace fields stored, serialized, protected, and tested but never used for application decisions. Understand retention effects before removing schema or fixture code.
- DO check whether route or tenant identity can be resolved once and passed explicitly to dependent queries. Preserve parallel fetching, cancellation, polling, and loading/error behavior.

### Project conventions

- DO remove duplicated cases and setup.
- AVOID excessive nesting and branching.
- DO remove stale skipped/xfailed tests.
- DO remove dead or unreachable branches.
- AVOID duplicated logic and business rules.
- DO remove unused or duplicate dependencies.
- AVOID unnecessary `try` blocks or fallbacks.
- AVOID redundant conditionals or `else` blocks.
- AVOID complex boolean logic and flag arguments.
- DO remove tests that reproduce production logic.
- AVOID exceptions used unnecessarily for control flow.
- AVOID speculative generality and premature abstraction.
- DO remove direct dependencies needed only transitively.
- DO remove libraries replaceable by the standard library.
- DO remove unused or unnecessarily detailed return values.
- PREFER early returns, short-circuiting, and guard clauses.
- DO remove deprecated, obsolete, or unmaintained libraries.
- DO remove stale or overly restrictive version constraints.
- DO remove unnecessary dependencies for trivial functionality.
- AVOID error translations or wrappers without distinct meaning.
- DO remove boolean flags and overly broad configuration objects.
- DO remove trivial tests that don't verify behavior or invariants.
- DO remove unnecessarily public helpers or duplicated entry points.
- DO simplify API, network, filesystem, cache, and lookup operations.
- DO simplify refreshes, reloads, saves, flushes, commits, and retries.
- DO remove excessive parametrization or useful missing parametrization.
- DO remove commented-out code, stale suppressions, and write-only state.
- AVOID long functions/classes or objects with too many responsibilities.
- AVOID surprising side effects or unclear ownership and state transitions.
- AVOID redundant assertions, `None` checks, validation, or defensive checks.
- DO remove overlapping unit/integration coverage without a distinct purpose.
- DO simplify database queries, N+1 queries, eager/lazy loads, and prefetches.
- DO remove brittle implementation-detail, ordering, or call-count assertions.
- PREFER explicit control flow, clear ownership, high cohesion, and low coupling.
- AVOID overly broad, duplicated, swallowed, or immediately re-raised exceptions.
- DO remove obsolete signatures, overloads, callbacks, hooks, or extension points.
- DO remove unnecessary mocks, patches, fixtures, factories, helpers, and snapshots.
- DO simplify computation, construction, collection materialization, and allocations.
- DO remove unused, redundant, derivable, optional, variadic, or always-identical parameters.
- DO simplify parsing, serialization, transformations, filtering, sorting, copying, and conversions.
- DO read and follow `AGENTS.md`. Fix anything that is inconsistent with the repository's conventions.
- AVOID unnecessary wrappers, forwarding methods, adapters, services, repositories, factories, or indirection.
- DO simplify validation, authorization, existence checks, defensive checks, synchronization, and transaction boundaries.
- DO remove obsolete flags, compatibility layers, configuration, CLI options, environment variables, and deprecation paths.
- AVOID primitive values used instead of domain types, recurring groups of data, long parameter lists, and unexplained values.
- AVOID methods that depend mainly on another object's data, excessive access to another object's internals, method-call chains.
- DO remove outdated versions where an upgrade provides a concrete maintenance, compatibility, security, or simplification benefit.
- AVOID changes spread across unrelated modules, modules with unrelated reasons to change, order-dependent operations, hidden coupling.
- DO remove unused imports, variables, constants, parameters, return values, functions, classes, modules, fixtures, helpers, factories, attributes, and exports.

## Reporting findings

- **Location:** Exact current file paths and line ranges.
- **Current design:** The workflow, state, contract, or abstraction under review.
- **Evidence of redundancy:** Consumer evidence and the unnecessary responsibility.
- **Smallest complete change:** What to remove or consolidate and which callers must change.
- **Benefit:** The concept, duplicate policy, or maintenance obligation removed.
- **Behavior and compatibility:** Preserved invariants, potential observable differences, and approval or deployment requirements.
- **Confidence and verification:** Evidence of safety, relevant existing tests, and remaining uncertainty.
