# Writing guidelines

Apply these guidelines to personal software projects. Follow explicit user instructions and project requirements.

## Language and accuracy

- Write concise American English in an active, professional voice. Use precise technical terms, exact identifiers, and actual UI labels.
- Verify claims against code, configuration, tests, and authoritative upstream documentation. Distinguish implemented, planned, simulated, and verified behavior. Support performance claims with measurements.
- Use present tense for current behavior and imperative verbs for changes. Avoid filler, marketing language, repetition, and sensitive information.
- Update affected documentation with implementation changes. Keep each detail in one primary document and link to it elsewhere.

## Markdown

- Use [GitHub Flavored Markdown](https://github.github.com/gfm/), uppercase root-level filenames, one level-one heading, sentence case, and a logical heading hierarchy. Respect required external naming conventions.
- Use paragraphs for explanations, bullets for related items, and numbered lists for procedures. Separate sections with a single blank line and end files with a newline.
- Format identifiers, paths, and commands as inline code and specify languages for code blocks. Use descriptive links and relative repository paths.
- Use periods for complete sentences. Avoid decorative elements, unnecessary badges, empty sections, and link footers.

## README

Introduce the project and its primary functionality. Include only relevant sections for features, requirements, installation, usage, technology, architecture, structure, configuration, and development.

- **Tech stack:** Use a three-column table with Category, Technology, and Details. List core technologies without rolling version labels or incidental dependencies.
- **Architecture:** When useful, use one top-to-bottom Mermaid diagram showing actual components, boundaries, and data flow. Use the same source in GitHub and Linear; omit custom styling and unnecessary nodes.
- **Project structure:** Use a fenced `text` tree with aligned descriptions of key files and directories. Omit generated artifacts.
- **Installation and usage:** Provide accurate prerequisites, permissions, credentials, and executable commands in order. Include examples or current screenshots only when useful.
- **License:** End with a level-two License heading containing only the verified license name linked to its file, such as [MIT](LICENSE). Preserve required legal notices and attribution.

## Changelog

Track `WRITING.md` and `CHANGELOG.md` in Git. Use the changelog as the single record of notable changes, following [Keep a Changelog](https://keepachangelog.com/). Do not create a separate `RELEASES.md`.

Keep Unreleased first, then released versions in reverse chronological order with headings such as `## 1.2.0 - YYYY-MM-DD`. Use applicable level-three categories in this order: Features, Improvements, Optimizations, Fixes, Security, Deprecated, Removed.

Assign each meaningful change to one category. Describe practical impact in concise bullets, group related changes, highlight breaking changes, and include migration instructions, security risks, or issue references when useful. Exclude raw commit logs and insignificant maintenance.

At release, move completed entries from Unreleased to the new version with the actual release date. Retain Unreleased and preserve published history.

## Release communication

Use the corresponding changelog entry for GitHub Releases and Linear project updates. Keep category headings, wording, and order identical.

- Use only the version tag as the title, such as `v1.0.0`. Omit duplicate version metadata, internal details, and link footers, including Full Changelog links.
- Use the established release archive name. Verify the tag, target commit, notes, prerelease status, asset name, and digest.
- Set Linear project health to reflect its actual condition. Publish unrelated progress updates separately and synchronize affected documentation.

## Versioning and release integrity

Follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html) where applicable: MAJOR for incompatible changes, MINOR for backward-compatible functionality or deprecations, and PATCH for backward-compatible fixes. Respect initial-development and platform version constraints.

Obtain authorization before committing, pushing, tagging, or publishing. Increment versions only for authorized releases. Synchronize metadata, changelog, tags, and assets; use `vX.Y.Z` for tags and `X.Y.Z` for project versions. Mark prereleases appropriately.

Before publishing, review changes against the previous release, verify links, run required checks, and validate the artifacts. Preserve Git history and published releases; never reuse a published version or tag. Document material historical corrections transparently. Report failed, skipped, or incomplete validation and confirm publication before claiming completion.
