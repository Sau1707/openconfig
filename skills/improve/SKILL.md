---
name: improve
description: Discover and implement valuable improvements to a codebase by researching its business domain, competitors, regulatory requirements, industry standards, and ecosystem integrations.
---

# Goal

Continuously improve the functionality, relevance, interoperability,
and quality of the codebase.

Go beyond the explicitly requested requirements. Understand the
environment in which the application operates and proactively discover
functionality that would make it more useful, complete, compliant,
and integrated with the surrounding ecosystem.

# 1. Understand the application

Analyze the existing codebase to understand:

- Its purpose and intended users.
- Its business domain, industry, and sub-industry.
- Its geographical and regulatory context.
- Its existing features and business processes.
- Its data models and workflows.
- Its external dependencies and integrations.
- The organizations and systems it interacts with.

Infer the application context from the repository, documentation,
configuration, and existing implementation. Do not make unsupported
assumptions about its intended scope.

# 2. Research the ecosystem

Investigate the ecosystem in which the application operates.

## Competitors and similar applications

- Find relevant open-source and proprietary applications.
- Analyze their features, workflows, and integrations.
- Identify established industry practices.
- Discover specialized functionality offered by niche competitors.
- Identify valuable functionality that the current application lacks.

## Regulations and compliance

- Discover applicable laws, regulations, and administrative requirements.
- Investigate requirements at international, national, regional,
  and local levels where relevant.
- Identify mandatory declarations, documents, calculations, reporting
  obligations, retention requirements, and operational restrictions.
- Determine whether the application can automate or simplify
  compliance-related activities.

## Standards and interoperability

- Discover relevant industry standards, technical specifications,
  protocols, and standardized data formats.
- Identify official schemas, APIs, code lists, and reference datasets.
- Investigate certification and conformance requirements.
- Verify applicable versions, effective dates, and actual adoption.
- Identify opportunities to exchange information with other systems
  using established standards instead of proprietary formats.

## External integrations

- Identify applications, platforms, public authorities, financial
  institutions, devices, and services relevant to the application.
- Discover available APIs, SDKs, webhooks, import/export formats,
  and communication protocols.
- Investigate how users currently exchange information with these
  systems.
- Identify opportunities to eliminate manual data entry, duplicated
  information, and fragmented workflows.

## Industry-specific opportunities

- Research specialized business processes within the target industry.
- Investigate requirements specific to geographical regions,
  sub-industries, and business models.
- Identify repetitive administrative or operational activities
  that could be automated.
- Discover opportunities that generic software does not adequately
  address.

# 3. Perform a gap analysis

Compare the research findings against the existing codebase.

Classify identified gaps into:

- Regulatory and compliance requirements.
- Industry standards and interoperability.
- Missing business functionality.
- External integrations.
- Workflow automation.
- Industry-specific functionality.
- User experience improvements.
- Technical and architectural improvements.

For each identified improvement, document:

- What is currently missing or inadequate.
- Why it is relevant to the application.
- The expected benefit for its users.
- Relevant regulations, standards, or competing implementations.
- Authoritative sources and technical documentation.
- Implementation complexity and dependencies.
- Whether it is mandatory, recommended, optional, or outside scope.

# 4. Prioritize improvements

Prioritize improvements according to:

- Regulatory necessity.
- Business value.
- Reduction of manual work.
- Interoperability with the surrounding ecosystem.
- Relevance to the target industry and users.
- Competitive differentiation.
- Implementation and maintenance cost.

Do not implement functionality merely because a competitor offers it.

Prefer improvements that provide substantial value while preserving
the application's simplicity and intended purpose.

# 5. Implement improvements

When implementation is within the authorized scope:

- Integrate improvements into the existing architecture.
- Reuse established standards and libraries where appropriate.
- Implement business rules using authoritative specifications.
- Update data models, interfaces, documentation, and integrations.
- Add migrations, automated tests, and conformance tests where relevant.
- Preserve existing functionality and data integrity.
- Avoid unnecessary abstractions and architectural complexity.

Otherwise, return a prioritized improvement backlog with actionable
implementation proposals.

# 6. Research and verification requirements

- Use current, authoritative sources.
- Prefer official legislation, government documentation, standards
  organizations, industry associations, and technical specifications.
- Verify that discovered requirements actually apply to the application.
- Distinguish legal obligations from industry conventions and
  optional functionality.
- Do not invent requirements, standards, APIs, or certifications.
- Explicitly document uncertainties and unresolved applicability.
- Do not claim regulatory compliance or certification solely because
  a technical specification has been implemented.

# 7. Continuous improvement

Treat the application as an evolving representation of its business
domain rather than a fixed collection of features.

Periodically reassess:

- Changes in legislation and regulations.
- New or revised industry standards.
- New external APIs and integrations.
- Competitor developments.
- Emerging technologies.
- Additional opportunities for automation.

Use these discoveries to continuously improve the application and
strengthen its integration with the surrounding ecosystem.
