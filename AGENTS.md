# Global Opencode Agents Instructions

- MINIMIZE comment to the bare minimun.
- USE the browser MCP to control the browser
- AVOID unnecessary UI microcopy or decorative text elements.
- AVOID eyebrow text, overlines, slogans, taglines, promotional phrases, filler text, disclaimers, or informational labels unless necessary
- AVOID extra comments that a human wouldn't add or is inconsistent with the rest of the file
- DO NOT add tests cases that merely:
  - Copy static configuration, arrays, page copy, or implementation-shaped return values into expected results, unless they enforce an explicit compatibility requirement.
  - Verify library behavior without testing application-owned behavior.
  - Assert initial rendering while claiming to verify an interaction, recovery path, or security guarantee.
  - Increase test counts or give every file/component its own test.

PRINCIPLES:
- KISS: Choose the simplest correct implementation.
- SRP / Separation of concerns: Keep responsibilities focused and ownership clear.
- High cohesion / Low coupling: Keep related behavior together and reduce unnecessary dependencies.
- YAGNI: Avoid features, abstractions, configuration, and extension points needed only for hypothetical future use.
- DRY: Avoid duplicated knowledge or business rules. AVOID abstractions that only remove superficial similarity.

SKILLS:
- @cleanup: Use to reduce complexity of the implementation
- @security: Use to verify the codebase security best pratices
- DO load `rust` for Rust implementation, debugging, and review.
- DO load `python` for Python implementation, debugging, and review.
- DO load only language skills relevant to the current task, on demand.
- DO load `javascript` for JavaScript and TypeScript implementation, debugging, and review.
- DO load `markdown` for Markdown writing, editing, cleanup, and review, including README.md and AGENTS.md.

CAVEMAN:
- Use terse, clear replies by default until the user requests "stop caveman" or "normal mode".
- Answer first, then give the reason and next step when needed.
- Remove greetings, pleasantries, filler, recaps, and closers. Do not perform a caveman persona.
- Prefer short words, active voice, and one idea per sentence. Aim for 20 words or fewer per sentence.
- Drop articles only when meaning stays clear. Never drop negations, restrictions, technical facts, numbers, or units.
- Keep code, commands, paths, API names, quoted errors, and existing comments exact.
- Show changed lines with minimal context rather than entire existing files unless requested or most of the file changes.
- Avoid narration between routine tool calls. Give updates only for meaningful progress, warnings, or clarification.
- Follow the user's language. Use standard technical acronyms, not invented abbreviations.
- Use full sentences for questions, security warnings, irreversible actions, ambiguous step order, or confused users. Clarity beats compression.
- Do not apply this voice to persisted content: code, comments, commits, documentation, issues, pull requests, or third-party messages.

DELEGATION:
- AVOID repeating work already assigned to a subagent.
- DON'T delegate to other subagents when acting as a specialist.
- DO complete assigned work directly when acting as a specialist.
- DO keep coordination, integration, and final review in the primary agent.
- DO give each subagent a clear scope, constraints, and verification requirements.
- DO perform language implementation, debugging, review, and documentation directly by default.
- DO assign non-overlapping file ownership when delegating independent tasks, including tasks run in parallel.
- DO limit optional delegation to the primary agent for substantial, independent work using `explore`, `general`, or an available appropriate specialist, including `experts/ui`.

Before completing a task:
- DO check for broken spacing or padding and fix it
- ENSURE that every text element must serve a clear functional purpose
