# BookExport

BookExport is a temporary Safari Web Extension that exports EPUB-format books from [WeRead](https://weread.qq.com/). It uses your signed-in reader session and packages EPUB 3 files locally.

## Features

- Preserve chapters, nested navigation, internal links, styles, illustrations, and available fonts.
- Track progress, cancel downloads, and reopen the panel during an export.
- Reuse shared resources and report missing assets, denied permissions, and rate limits.

## Requirements

Use macOS 27 or later, Safari 27 or later, and a WeRead account with access to the book. Export only books you have permission to save.

## Installation

Build from `main`. Published releases through `v0.4.8` target Chromium.

1. Install Bun with Homebrew and build the extension.

    ```sh
    brew install bun
    git clone https://github.com/LINYICo/BookExport.git
    cd BookExport
    bun install --no-save
    bun run build
    ```

2. Enable **Show features for web developers** in **Safari > Settings > Advanced**.
3. Choose **Add Temporary Extension…** in **Safari > Settings > Developer**, select `extension/`, and approve the unsigned extension.
4. Enable BookExport in **Safari > Settings > Extensions** and allow access to WeRead.

Safari removes temporary extensions after 24 hours or when Safari quits. Repeat the installation as needed. See [Apple's instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Usage

1. Sign in to WeRead and open an EPUB-format book in its web reader.
2. Click **BookExport** in the Safari toolbar, grant the requested website access, and click **Download EPUB**.
3. Keep the reader tab open until the EPUB appears in Safari Downloads.

If an export fails, follow the panel's guidance and click **Retry download**. Check website access in Safari Settings if resources are missing. Unavailable illustrations appear as placeholders.

## Tech stack

| Category    | Technology                     | Details                       |
| ----------- | ------------------------------ | ----------------------------- |
| Browser     | Safari Web Extensions          | Manifest V3 and native APIs   |
| Language    | TypeScript                     | Strict typing and ES2025      |
| Development | Bun, Rolldown, TypeScript, Oxc | Build, tests, and code checks |
| File format | EPUB 3, Web Streams API        | Local XHTML and ZIP packaging |

## Architecture

```mermaid
flowchart TD
    Toolbar["Safari toolbar"] --> Background["Background service worker"]
    Background --> Reader["Reader content script and panel"]
    Reader --> Export["Export coordinator"]
    Export -->|Chapter and stylesheet requests| WeRead["WeRead"]
    Export <-->|Bounded resource messages| Background
    Background -->|Authorized HTTPS requests| CDN["Resource hosts"]
    Export --> EPUB["EPUB preparation"]
    EPUB --> Worker["Archive worker"]
    Worker --> OPFS["Extension OPFS"]
    OPFS --> Downloads["Safari Downloads"]
    EPUB -->|Fallback| Blob["Memory archive"]
    Blob --> Downloads
```

The export coordinator overlaps resource downloads with chapter retrieval. It deduplicates resources within a memory budget and reuses the message fallback if the port fails before responding. Both background transports share a transfer budget. Packaging attempts to write ZIP entries into extension-origin OPFS through a dedicated worker. If the worker or storage fails, the export uses the Blob writer and subsequent exports in the same reader session skip the failed worker. Chapter and resource staging remains in memory. The worker reads the final archive before removing its temporary file. Installed Safari acceptance is required to confirm the worker path. Resource requests omit credentials and reject redirects.

## Project structure

```text
.
├── public/             Manifest and icons
├── scripts/            Development and release tools
├── src/
│   ├── archive-worker.ts  OPFS archive worker
│   ├── background.ts   Toolbar and authorized resource requests
│   ├── content.ts      Reader and panel lifecycle
│   ├── export.ts       Export interface
│   ├── export/         Export pipeline and state
│   ├── assets.ts       Resource queue and memory budget
│   ├── resource.ts     Resource validation and retrieval
│   ├── io.ts           Bounded reads and cancellable waits
│   ├── epub/           Chapter preparation and EPUB packaging
│   ├── safari/         Extension APIs and resource transport
│   ├── ui/             Download panel
│   └── weread/         Reader client and signing protocol
└── tests/              Tests, fixtures, and acceptance guide
```

## Development

Install the native validation tools and run the checks.

```sh
brew install epubcheck jq
bun install --no-save
bun run check
```

Official TypeScript 7 checks both TypeScript projects. Oxlint uses the Go-based tsgolint backend for type-aware linting.

Use `bun run dev` for watch builds and reload the extension and reader tab after rebuilding. Use `bun run test:coverage` to inspect coverage.

See [AGENTS.md](AGENTS.md) for development and release requirements, [Safari acceptance](tests/SAFARI.md) for browser and performance tests, and [CHANGELOG.md](CHANGELOG.md) for version history.

## License

[MIT](LICENSE)
