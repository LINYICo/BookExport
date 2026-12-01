# Writing guidelines

Apply these guidelines to all personal software projects. Follow explicit user instructions and project-specific requirements.

## Language and accuracy

- Write concise, natural American English in an active, professional voice. Lead with relevant information and use short paragraphs, descriptive headings, and precise action verbs.
- Use official product names, established technical terms, exact identifiers, and actual UI labels. Keep terminology consistent across documents.
- Verify factual claims against the implementation, configuration, test results, and authoritative upstream documentation. Accurately describe behavior, scope, requirements, permissions, limitations, and component responsibilities.
- Support quantitative performance and resource claims with verified measurements. Distinguish implemented, planned, simulated, and verified behavior. Report uncertainty and incomplete validation accurately.
- Use present tense for current behavior and imperative verbs for change entries. Avoid filler, marketing language, unsupported claims, and repetition.
- Exclude credentials, private information, and sensitive internal details from public documentation.
- Update affected documentation alongside implementation changes. Avoid unrelated rewrites and keep each detail in its primary document.

## Markdown and file naming

- Use [GitHub Flavored Markdown](https://github.github.com/gfm/), uppercase root-level Markdown filenames, a single level-one heading, sentence case, and a logical heading hierarchy. Respect required external naming conventions.
- Use paragraphs for explanations, unordered lists for related items, and ordered lists for sequential instructions.
- Use inline code for technical identifiers, commands, filenames, and paths. Specify language identifiers for fenced code blocks.
- Separate paragraphs and sections with a single blank line. End files with a newline. Use periods for complete sentences and omit them from headings and short fragments.
- Use descriptive links and relative paths within repositories. Place necessary links within the relevant content.
- Use a concise table for the README Tech stack section. Prefer prose and lists elsewhere. Avoid decorative elements, unnecessary badges, empty sections, and link footers in all documents and release notes.
- Track `WRITING.md` and `CHANGELOG.md` in Git. Commit affected documentation alongside implementation changes and keep GitHub and Linear documentation synchronized.

## README

Maintain a concise `README.md` that introduces the project and its primary functionality. Choose sections according to project scope: Features, Tech stack, Architecture, Project structure, Requirements, Installation, Usage, Configuration, and Development.

- **Tech stack:** Use a three-column table with Category, Technology, and Details. List only core technologies actually used. Omit incidental dependencies, auxiliary tools, and rolling version labels.
- **Architecture:** When useful, include one top-to-bottom Mermaid diagram focused on actual components, runtime boundaries, and data flow. Use the same Mermaid source in GitHub and Linear with native platform rendering. Avoid unnecessary nodes, custom colors, and decorative styling.
- **Project structure:** Use a fenced `text` block with tree characters and brief, aligned descriptions of key files and directories. Omit unnecessary generated artifacts.
- **Installation and usage:** Provide executable commands in the project's required order, accurate prerequisites, and practical examples. Identify features that require optional dependencies, permissions, or credentials.
- **Visual presentation:** Include screenshots and demonstrations only when they improve understanding. Ensure they reflect the current implementation.
- **License:** End with a level-two License heading containing only the verified license name linked to the actual license file, for example `[MIT](LICENSE)`. Preserve legally required notices and attribution in their appropriate locations.

Link to dedicated documentation when additional detail is necessary.

## Changelog

Maintain one `CHANGELOG.md` as the authoritative record of notable changes. Adapt the structure of [Keep a Changelog](https://keepachangelog.com/) to the following guidelines. Do not maintain a separate `RELEASES.md`.

Keep an Unreleased section at the top and released versions in reverse chronological order. Use the version heading format `## 1.2.0 - YYYY-MM-DD`.

Use only applicable level-three categories in this order:

- **Features:** New functionality.
- **Improvements:** Enhancements to existing functionality and user experience.
- **Optimizations:** Performance, resource usage, and efficiency improvements.
- **Fixes:** Corrections to defects and unintended behavior.
- **Security:** Security improvements and vulnerability fixes.
- **Deprecated:** Functionality scheduled for removal.
- **Removed:** Removed functionality, interfaces, or compatibility support.

Assign each change to one category. Highlight significant breaking changes, migration requirements, and security risks prominently.

Record completed, meaningful changes as concise bullets describing their practical impact. Use precise action verbs and describe changes directly. Group related changes and include relevant technical details, migration instructions, and issue or pull request references when useful. Exclude raw commit logs and insignificant maintenance.

Record notable changes under Unreleased during development. At release, move the applicable entries into the new version section using the actual release date. Retain Unreleased for future development.

## Release communication

Use the corresponding Changelog entry as the single source for GitHub Releases and Linear project updates.

- Use only the Git version tag as the title, for example `v1.0.0`. Omit project names, dates, subtitles, and additional text.
- Publish identical category headings, wording, and entry order on both platforms.
- Exclude internal-only details, duplicate version metadata, and link footers, including Full Changelog links.
- Use the project’s release archive name across tags. Verify the published tag, target commit, release notes, prerelease status, asset name, and digest.
- Set Linear project health according to its actual condition. Publish unrelated progress updates separately when necessary.

## Versioning and release integrity

Follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html) where applicable:

- **MAJOR:** Incompatible changes to the public interface or compatibility contract.
- **MINOR:** Backward-compatible functionality and deprecations.
- **PATCH:** Backward-compatible fixes.

Follow the project's established policy for initial development and platform-specific version constraints. Increment versions only when preparing an authorized release.

Synchronize version metadata, tags, Changelog entries, and release assets. Use `vX.Y.Z` for Git tags and `X.Y.Z` for project versions. Mark prereleases appropriately.

Before publishing, review changes against the previous release, verify documentation and links, run required checks, and validate release artifacts.

Obtain required authorization before committing, pushing, tagging, or publishing. Preserve Git history and published releases. Never reuse a published version or tag. Document material historical corrections transparently.

Report failed or skipped checks, incomplete validation, and unresolved issues accurately. Confirm successful validation and publication before reporting completion.
