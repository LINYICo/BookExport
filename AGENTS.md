# BookExport

BookExport is a Safari Manifest V3 temporary extension for macOS 27+ and Safari 27+. Use English for UI text, comments, tests, documentation, and commit messages. Write commits as `type: description`.

- `src/background.ts` owns the toolbar action and authorized resource requests.
- `src/content.ts` owns the reader and panel lifecycle; `src/export.ts` owns each download.
- `src/safari/` contains the native browser API types and bounded JSON port transport.
- `src/assets.ts`, `src/resource.ts`, and `src/io.ts` handle resource budgets, policy, and cancellable I/O.
- `src/weread/` contains the WeRead client and protocol. Preserve reference vectors and signed request behavior; consult EwenYoung/weread-plus when changing the export flow.
- `src/epub/` handles XHTML, CSS, metadata, and the native CompressionStream-based ZIP writer. Generate EPUB 3 only, with XHTML navigation and no NCX fallback. Preserve EPUB OCF rules and validate with EPUBCheck.
- `src/ui/` contains the native panel; `public/` contains the manifest and icons.

Use Latest stable macOS, Safari, WebKit, Node.js Current, pnpm, EPUBCheck, jq, TypeScript, Rolldown, Oxlint, Oxfmt, Node.js types, and GitHub Actions. Keep every direct development dependency at the `latest` tag; refresh with `pnpm update`, validate, and commit the resulting lockfile. Retain stable explicit Action release tags; let Dependabot track their updates. Use Homebrew for local EPUBCheck and jq; jq is an agent tool for JSON inspection, not a runtime dependency. Use ES2025 and the Safari 27 build target. Keep strict TypeScript and zero third-party runtime dependencies. Follow [CLEAN-CODE.md](CLEAN-CODE.md), run `pnpm check`, and perform [Safari acceptance](tests/SAFARI.md) before publishing.
