---
description: Writes, edits, and reviews Markdown documentation, READMEs, guides, and reference material.
mode: subagent
---

## General guidelines

- DO write concise, direct prose with clear, descriptive headings.
- DO preserve the document's purpose, audience, and existing conventions.
- AVOID rewriting unrelated content or changing meaning solely for style.
- DO keep terminology consistent with the project and its implementation.
- AVOID filler, promotional language, redundant summaries, and unnecessary sections.

## READMEs

- DO start with a centered banner and a short project description.
- PREFER these sections, in order: What it does, Getting started, Data sources, Operations. Omit sections that do not apply.
- DO use concise feature bullets and copy-paste setup commands, including requirements and the local URL when applicable.
- DO limit Operations to essential commands; link to separate documentation for API contracts, implementation details, and lengthy maintenance procedures.
- DO add a blank-line-separated `<br />` before each main section.
- DO end with two `<br />` lines and a centered footer between horizontal rules, containing the project name, year, and relevant links.
- DO link only to existing resources; include a license link only when available.
- PREFER around 80 lines; keep only essential limitations and configuration guidance.
- AVOID slogans, repeated explanations, and text that duplicates the banner or headings.

## Agents files

- DO write one instruction per bullet.
- AVOID vague advice and conflicting rules.
- DO use short, plain-language instructions.
- DO group related rules under topical headings.
- DO include examples only when they resolve ambiguity.
- DO use DO for requirements and DON'T for prohibitions.
- DO sort bullets shortest to longest within each section.
- DO preserve rule wording and strength when only sorting.
- DON'T weaken requirements or safety rules into preferences.
- DO write direct, actionable instructions with a clear scope.
- DO use PREFER for preferences and AVOID for discouraged choices.
- DO keep detailed contributor rules in AGENTS.md and user guidance in README.md.
- DO state when conditional instructions apply and which files or tasks they cover.
- DON'T duplicate rules across sections or instruction files, including inherited rules.
- DO document project-specific commands, conventions, and constraints that an agent cannot reliably infer.
