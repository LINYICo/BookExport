# BookExport repository instructions

Follow [WRITING.md](WRITING.md). Write UI text, test names, documentation, and commit messages in American English. Use `type: description` for commits.

## Code

- Never write comments in project code. Remove line, block, inline, documentation, and configuration comments from source, scripts, tests, fixtures, styles, and workflows. Use names, types, tests, and Markdown to explain intent. Preserve string literals, protocol data, and required legal notices.
- Use strict TypeScript, ES2025, and native Safari 27 or later APIs. Keep runtime dependencies empty and Bun APIs confined to development scripts and tests.
- Follow the [component boundaries](README.md#project-structure). Preserve WeRead signed requests, [reference fixtures](tests/SAFARI.md#reference-fixtures), EPUB 3 navigation, chapter links, styles, illustrations, and Open Container Format requirements.
- Validate external data and resource sender identity. Enforce URL policy, website permissions, credential omission, redirect rejection, and response and transfer size limits.
- Use extension-origin OPFS only. Keep the Blob fallback until installed Safari acceptance confirms the worker path. Close workers and remove temporary files on completion or cancellation.
- Pass one cancellation signal through each export. Preserve request pacing, concurrency, memory budgets, and rate-limit handling. Avoid duplicate requests and transformations; bound caches and release unused data promptly.

## Toolchain

- Use the latest stable macOS, Safari, WebKit, Bun, EPUBCheck, and `jq`. Install native tools through Homebrew and use `jq` for JSON inspection.
- Declare direct dependencies as `latest` in `devDependencies`. Use stable releases, including official TypeScript 7 or later. Reject prereleases with `bun run check:deps`.
- Install with `bun install --no-save` and update with `bun update --latest --no-save`. Do not commit lockfiles or enable runtime auto-install.
- Use stable Rolldown APIs, close bundles, and reject non-native imports in watch and release builds.
- Use Oxlint with the Go-based tsgolint backend and official TypeScript checks for both TypeScript projects, including declarations. Pin GitHub Actions to stable release tags and use Dependabot for updates.

## Validation and release

1. Run `bun run check` and preserve regression tests. Use Safari MCP for browser development and acceptance, or Computer Use if Safari MCP is unavailable.
2. Follow [Safari acceptance](tests/SAFARI.md) before publishing. Report actual results and any skipped or failed checks; quantify performance only with comparable measurements.
3. Obtain authorization for the version and update `package.json` and [CHANGELOG.md](CHANGELOG.md). The build injects the version into the manifest.
4. Run `bun run release`, verify `BookExport.zip` against the release allowlist, and follow [release communication](WRITING.md#release-communication).
