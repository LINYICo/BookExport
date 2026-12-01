# BookExport repository instructions

BookExport is a temporary Safari Manifest V3 extension for macOS 27 and Safari 27 or later. Follow [WRITING.md](WRITING.md) for documentation and release notes. Write UI text, tests, documentation, and commit messages in American English. Use `type: description` for commits. Keep project code free of comments.

## Component boundaries

- `src/background.ts` owns the toolbar action and authorized resource requests.
- `src/content.ts` owns the reader and panel lifecycle. `src/export.ts` owns each export task.
- `src/safari/` defines browser APIs and handles bounded JSON port transfers.
- `src/assets.ts`, `src/resource.ts`, and `src/io.ts` handle resource budgets, URL policy, and cancellable I/O.
- `src/weread/` owns the WeRead client and protocol. Preserve signed requests and the reference vectors. Consult [WeRead Plus](https://github.com/EwenYoung/weread-plus) when changing the export flow.
- `src/epub/` owns XHTML, CSS, metadata, and the native `CompressionStream` ZIP writer. Generate EPUB 3 with XHTML navigation, preserve EPUB Open Container Format rules, and validate output with EPUBCheck.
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
- Keep each direct dependency on the `latest` tag and commit `bun.lock`. Keep build, lint, format, type checking, and test tools in `devDependencies`. The extension has no third-party runtime dependencies. Use Bun APIs only in development scripts and tests. Disable runtime auto-install and install from the committed lockfile before running tools. Use the stable Rolldown bundler and watcher APIs and close bundles after use. Preserve separate browser and tool TypeScript projects. Use `bun install --frozen-lockfile` for a reproducible install. Use `bun update` to refresh the lockfile, then validate and commit it with the dependency update.
- Pin GitHub Actions to explicit stable release tags and let Dependabot track updates.
- Run `bun run check` and complete [Safari acceptance](tests/SAFARI.md) before publishing. CI checks the source, EPUB output, build, and release ZIP on macOS. Run `bun run test:coverage` for the unit test coverage baseline. Keep the full tsrs project checks until the combined Oxlint check proves equivalent, including declaration files.

## Release preparation

1. Confirm the authorized version and update `package.json` and `CHANGELOG.md`. The build writes the package version into `extension/manifest.json`.
2. Run `bun run release` to run the project checks and create `BookExport.zip`. Verify the archive and complete Safari acceptance.
3. Follow the [release communication requirements](WRITING.md#release-communication) to verify and synchronize the GitHub release and Linear project update.
