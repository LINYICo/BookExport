# BookExport repository instructions

BookExport is a temporary Safari Manifest V3 extension for macOS 27 and Safari 27 or later. Follow [WRITING.md](WRITING.md) for documentation and release notes. Write UI text, tests, documentation, and commit messages in American English. Use `type: description` for commits. Keep project code free of comments.

## Component boundaries

- `src/background.ts` owns the toolbar action and authorized resource requests.
- `src/content.ts` owns the reader and panel lifecycle. `src/export.ts` owns each export task.
- `src/safari/` defines browser APIs and handles bounded JSON port and request/reply transfers.
- `src/assets.ts`, `src/resource.ts`, and `src/io.ts` handle resource budgets, URL policy, and cancellable I/O.
- `src/weread/` owns the WeRead client and protocol. Preserve signed requests and the reference vectors. Consult [WeRead Plus](https://github.com/EwenYoung/weread-plus) when changing the export flow.
- `src/epub/` owns XHTML, CSS, chapter preparation, metadata, and the native `CompressionStream` ZIP writer. Generate EPUB 3 with XHTML navigation, preserve EPUB Open Container Format rules, and validate output with EPUBCheck.
- `src/ui/` owns the download panel. `public/` holds the manifest template and icons.

## Implementation

- Keep browser entry points small and protocol details in the WeRead modules.
- Use one cancellation signal per export. Pass it to requests, waits, resource workers, and ZIP compression.
- Validate external data at its boundary and retain precise types after validation.
- Keep extension permissions scoped to the reader and supported resource hosts. Apply URL policy before fetching resources, omit credentials, reject redirects, and bound streamed response sizes.
- Use native APIs, strict TypeScript, and zero third-party runtime dependencies. Keep the ES2025 and Safari 27 targets.

## Toolchain and validation

- Use Safari MCP for Safari development and acceptance. Use Computer Use only when Safari MCP is unavailable.
- Use the latest stable macOS, Safari, WebKit, Bun, EPUBCheck, and `jq`. Install EPUBCheck and `jq` through Homebrew. Use `jq` for JSON inspection.
- Keep each direct dependency on the `latest` tag. Use stable releases except for the official tsrs beta on the `latest` tag until its stable release. Verify installed versions with `bun run check:deps`. Do not commit a dependency lockfile. Install with `bun install --no-save` and refresh with `bun update --latest --no-save`. Keep development tools in `devDependencies` and runtime dependencies empty. Use Bun APIs only in scripts and tests. Disable runtime auto-install. Use stable Rolldown APIs, reject non-native imports during both watch and release builds, close bundles after use, and preserve separate browser and tool TypeScript projects.
- Pin GitHub Actions to explicit stable release tags and let Dependabot track updates.
- Run `bun run check` and complete [Safari acceptance](tests/SAFARI.md) before publishing. CI checks the source, EPUB output, build, and release ZIP on macOS. Run `bun run test:coverage` for the unit test coverage baseline. Use tsrs for both Oxlint type-aware linting and standalone project checks. Follow its official latest beta releases until the stable version is available; never install nightly or development builds. Keep full project type checks to cover declaration files and files excluded by lint rules.

## Release preparation

1. Confirm the authorized version and update `package.json` and `CHANGELOG.md`. The build writes the package version into `extension/manifest.json`.
2. Run `bun run release` to run the project checks and create `BookExport.zip`. Verify the archive and complete Safari acceptance.
3. Follow the [release communication requirements](WRITING.md#release-communication) to verify and synchronize the GitHub release and Linear project update.
