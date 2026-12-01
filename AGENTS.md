# BookExport repository instructions

Follow [WRITING.md](WRITING.md) for all documentation and release communication. Write UI text, test names, documentation, and commit messages in American English. Use `type: description` for commits.

## Code requirements

- Do not write comments in any project code. Remove existing line, block, documentation, inline, and configuration comments from source, scripts, tests, fixtures, styles, and workflows. Express intent through names, types, structure, and tests; place necessary explanations in Markdown. Preserve string literals, protocol data, and required legal notices.
- Use native Safari APIs, strict TypeScript, ES2025, and Safari 27 or later. Keep runtime dependencies empty. Use Bun APIs only in development scripts and tests.
- Keep browser entry points small. Preserve the component boundaries in [README.md](README.md#project-structure) and put protocol details in `src/weread/`.
- Preserve signed requests, reference vectors, EPUB 3 navigation, chapter links, styles, illustrations, and Open Container Format requirements. Consult [WeRead Plus](https://github.com/EwenYoung/weread-plus) before changing the export protocol.
- Validate untrusted data at its boundary. Apply resource URL and sender policy, check website permissions, omit credentials, reject redirects, validate transfer offsets and lengths, and bound response sizes.
- Use one cancellation signal per export. Pass it through requests, waits, resource workers, and ZIP compression. Preserve request pacing, concurrency and memory limits, rate-limit handling, and cancellation. Verify changes in download efficiency without increasing server load.
- Use bounded caches and release temporary data when its owner finishes. Avoid duplicate requests and unnecessary data transformations.

## Toolchain

- Use the latest stable macOS, Safari, WebKit, Bun, EPUBCheck, and `jq`. Install native tools through Homebrew and use `jq` for JSON inspection.
- Keep direct dependencies on the `latest` tag. Use stable releases except for the official tsrs beta until tsrs reaches a stable release. Never install nightly or development builds. Validate installed versions with `bun run check:deps`.
- Install with `bun install --no-save` and refresh with `bun update --latest --no-save`. Do not commit lockfiles or enable runtime auto-install.
- Put build, lint, format, type checking, and test tools in `devDependencies`. Use stable Rolldown APIs and reject non-native imports in watch and release builds. Close bundles after use.
- Use Oxlint type-aware linting with tsrs and retain standalone checks for both TypeScript projects, including declaration files. Pin GitHub Actions to stable release tags and let Dependabot track updates.

## Validation

- Run `bun run check`. GitHub Actions checks formatting, types, unit tests, coverage, EPUB output, build, and release archive on macOS.
- Use Safari MCP for browser development and acceptance; use Computer Use only when Safari MCP is unavailable. Follow [Safari acceptance](tests/SAFARI.md) for real extension checks and performance measurements.
- Keep regression tests for resource limits, cancellation, transport failures, EPUB structure, and protocol changes. Preserve the reference fixtures documented in the acceptance guide.
- Report observed results and skipped or failed checks accurately. Do not claim performance gains without comparable measurements.

## Release preparation

1. Obtain authorization for the version and update `package.json` and [CHANGELOG.md](CHANGELOG.md). The build injects the version into the manifest.
2. Run `bun run release`, verify `BookExport.zip`, and complete Safari acceptance. Ship only the extension files on the release allowlist.
3. Follow [WRITING.md](WRITING.md#release-communication) to publish and verify identical release notes in GitHub and Linear.
