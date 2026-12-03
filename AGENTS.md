# BookExport repository instructions

Follow [WRITING.md](WRITING.md). Write UI text, test names, documentation, and commit messages in American English. Use `type: description` for commits.

## Code

- Use descriptive names, strict types, tests, and Markdown instead of code comments. Preserve required legal notices, protocol data, and string literals.
- Target ES2025 and native Safari 27 or later APIs. Keep runtime dependencies empty and Bun APIs confined to development scripts and tests.
- Follow the [component boundaries](README.md#project-structure). Preserve WeRead signed requests, [reference fixtures](tests/SAFARI.md#reference-fixtures), EPUB navigation, chapter links, styles, illustrations, and Open Container Format requirements.
- Validate external data, sender identity, URL policy, website permissions, response sizes, and transfer boundaries. Omit credentials from resource requests and reject redirects.
- Pass one cancellation signal through each export. Preserve request pacing, concurrency, shared transfer reservations, memory budgets, and rate-limit handling.
- Use extension-origin OPFS only. Keep the Blob fallback until installed Safari acceptance confirms the worker path. Validate worker messages and reject incomplete archive results. Close workers and attempt temporary file cleanup even when writes fail. Avoid duplicate work and release unused data promptly.

## Toolchain

- Use the latest stable macOS, Safari, WebKit, Bun, EPUBCheck, and `jq`. Install native tools through Homebrew.
- Declare direct development dependencies as `latest`. Reject prereleases and require official TypeScript 7 or later with `bun run check:deps`.
- Install with `bun install --no-save` and update with `bun update --latest --no-save`. Do not commit lockfiles or enable runtime auto-install.
- Use stable Rolldown APIs, close bundles, and reject non-native imports. Use Oxlint with the Go-based tsgolint backend, Oxfmt, and official TypeScript checks for both TypeScript projects.
- Pin GitHub Actions to stable release tags and use Dependabot for updates.

## Validation and release

1. Run `bun run check` and preserve regression tests.
2. Follow [Safari acceptance](tests/SAFARI.md) before publishing. Report skipped or failed checks separately from CI. Quantify performance only with comparable measurements.
3. Obtain authorization for the release version, update `package.json`, and move completed changelog entries into the release section. The build injects the manifest version.
4. Run `bun run release`, verify `BookExport.zip` against the release allowlist, and follow [release communication](WRITING.md#release-communication).
