---
name: documentation
description: Use when writing, updating, reviewing, or organizing any documentation, including user guides, API references, tutorials, and diagrams.
---

# Documentation

- PREFER the minimum amount of prose necessary for understanding.
- DO use Minimalist Technical Writing and visual-first documentation.
- DO use precise domain terminology. Define unfamiliar terms on first use.
- DO target CEFR B1 English. Allow B2 where technical precision requires it.
- AVOID filler, marketing language, idioms, unnecessary adjectives, and redundant explanations.
- DO use active voice, present tense, and direct statements. Use the imperative for instructions.
- DO follow ISO 24495-1 Plain Language principles and ASD-STE100-inspired Simplified Technical English.
- PREFER diagrams, tables, formulas, and examples over prose when they communicate information more effectively.
- DO preserve technical accuracy and completeness. AVOID simplifying technical concepts solely to reduce linguistic complexity.

## Language and readability

- DO express one principal idea per sentence.
- PREFER paragraphs of one to three sentences.
- DO write descriptive headings, preferably two to six words.
- PREFER sentences of 10–15 words. AVOID exceeding 20 words where practical.
- DO use consistent terminology for the same concept throughout the documentation.
- PREFER concrete words and explicit references over abstract or ambiguous expressions.
- PREFER short, parallel lists for related items. Use numbered lists for ordered steps.
- AVOID unnecessary abbreviations, synonyms for established terms, and complex grammatical constructions.

## Information architecture

- DO address one principal topic per section.
- PREFER practical examples over abstract explanations.
- PREFER links to existing explanations over repeated content.
- DO follow the existing documentation structure, tooling, and conventions.
- PREFER the Diátaxis framework: tutorials, how-to guides, reference, and explanation.
- DO document prerequisites, constraints, exceptions, and failure conditions where relevant.
- AVOID redundant introductions, summaries, conclusions, and sections without a distinct purpose.
- DO use progressive disclosure. Present essential information first and link to supporting details.

## Visual presentation

- DO select the representation according to the information being communicated.
- PREFER Mermaid or SVG for technical diagrams, subject to existing project tooling.
- DO use graphics as the primary representation of information when they improve comprehension.

| Information                       | Preferred representation    |
| --------------------------------- | --------------------------- |
| System architecture               | Architecture diagram        |
| Component relationships           | Component diagram           |
| Data models                       | Entity-relationship diagram |
| Processes and workflows           | Flowchart                   |
| Interactions and API calls        | Sequence diagram            |
| Object lifecycles                 | State diagram               |
| Data transformations              | Data flow diagram           |
| Decision logic                    | Decision tree               |
| Dependencies                      | Dependency graph            |
| Hierarchical structures           | Tree diagram                |
| Comparisons and structured values | Table                       |
| Quantitative trends               | Chart                       |
| Mathematical relationships        | Formula                     |
| Implementation and usage          | Code example                |
| User interfaces                   | Annotated screenshot        |
| Definitions and constraints       | Short text                  |

- DO keep diagrams focused on one principal concept.
- DO ensure diagrams remain readable at the intended display size.
- PREFER short, precise diagram labels and a consistent visual notation.
- DO provide concise captions or text alternatives where needed for interpretation and accessibility.
- AVOID imposing a fixed text-to-graphics ratio. Prefer the representation that minimizes cognitive load.
- AVOID decorative graphics, unnecessary visual complexity, and diagrams that merely repeat simple statements.
- AVOID duplicating diagram content in surrounding prose. Retain essential rules and explanations that the graphic cannot communicate clearly.

## Examples and reference

- DO use valid, minimal, representative code examples.
- DO distinguish implemented behavior from proposed or hypothetical behavior.
- DO verify technical statements against the implementation and authoritative sources.
- DO preserve actual API names, signatures, types, defaults, units, and return values.
- AVOID invented behavior, unverified examples, and unnecessary implementation details.
- PREFER tables for parameters, options, constraints, and error conditions when they remain readable.

## Verification

- DO check links, code examples, tables, and diagram rendering.
- DO review the changes for further simplification after verification.
- DO verify technical accuracy, terminology consistency, and documentation coverage.
- DO remove redundant text and replace unnecessarily dense prose with appropriate visual representations.
- DO check that essential information remains available without relying solely on color or visual interpretation.
- DO run configured documentation builds, formatting, linting, and relevant example tests. Report checks actually run and any failures or limitations.
