# BookExport

BookExport is a temporary Safari Web Extension that exports EPUB-format books from [WeRead](https://weread.qq.com/). It retrieves chapters through your signed-in reader session and assembles EPUB 3 files locally without third-party runtime dependencies.

## Features

- Export chapters, nested navigation, internal links, chapter styles, illustrations, and available fonts.
- Track progress, cancel an export, or close and reopen the download panel.
- Reuse resources across chapters and report missing resources, denied permissions, and rate limits.

## Requirements

Use macOS 27 or later, Safari 27 or later, and a WeRead account with access to the book. BookExport supports EPUB-format books. Export only books you have permission to save.

## Installation

Build the Safari extension from the `main` branch. Published releases through `v0.4.8` target Chromium.

1. Install Bun with Homebrew and build the extension.

    ```sh
    brew install bun
    git clone https://github.com/LINYICo/BookExport.git
    cd BookExport
    bun install --no-save
    bun run build
    ```

2. In Safari, open **Safari > Settings > Advanced** and enable **Show features for web developers**.
3. In **Safari > Settings > Developer**, choose **Add Temporary Extension…** and select `extension/`. Approve the unsigned extension when prompted.
4. Enable BookExport in **Safari > Settings > Extensions** and allow access to WeRead.

Safari removes temporary extensions after 24 hours or when Safari quits. Repeat the installation as needed. See [Apple's temporary extension instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Usage

1. Sign in to WeRead and open a book in the web reader.
2. Click **BookExport** in the Safari toolbar. Grant access to the requested resource websites and click **Download EPUB**.
3. Keep the reader tab open until the EPUB appears in Safari Downloads. If the export fails, follow the panel's guidance and click **Retry download**.

If illustrations or fonts are missing, check BookExport's website access in Safari Settings. Unavailable or unsupported illustrations appear as placeholders. Requests that redirect are blocked. Follow the displayed retry guidance if WeRead limits requests.

## Tech stack

| Category    | Technology               | Details                                          |
| ----------- | ------------------------ | ------------------------------------------------ |
| Browser     | Safari Web Extensions    | Manifest V3 and native browser APIs              |
| Language    | TypeScript               | Strict typing, ES2025, and Safari 27             |
| Development | Bun, Rolldown, Oxc        | Package management, build, tests, and code checks |
| File format | EPUB 3, Web Streams API  | Local XHTML and ZIP packaging                    |

## Architecture

```mermaid
flowchart TD
    Toolbar["Safari toolbar"] --> Background["Background service worker"]
    Background --> Reader["Reader content script and panel"]
    Reader --> Export["Export coordinator"]
    Export -->|Chapter and stylesheet requests| WeRead["WeRead"]
    Export <-->|Bounded resource messages| Background
    Background -->|Authorized HTTPS requests| CDN["Resource hosts"]
    Export --> EPUB["EPUB preparation and packaging"]
    EPUB --> Downloads["Safari Downloads"]
```

The export coordinator retrieves chapters sequentially and overlaps stylesheet and resource work. A bounded queue deduplicates resources, preserves request pacing, and releases its indexes before packaging. The background worker checks website permissions and transfers resource bytes in chunks. If a port fails before its response, subsequent requests in the reader session use the message fallback. Resource requests omit credentials and reject redirects.

## Project structure

```text
.
├── public/             Manifest and icons
├── scripts/            Dependency checks, build, and release
├── src/
│   ├── background.ts   Toolbar and authorized resource requests
│   ├── content.ts      Reader and panel lifecycle
│   ├── export.ts       Export coordination and cancellation
│   ├── assets.ts       Resource scheduling and memory budget
│   ├── resource.ts     Resource validation and retrieval
│   ├── io.ts           Bounded reads and cancellable waits
│   ├── epub/           Chapter preparation and EPUB packaging
│   ├── safari/         Extension APIs and resource transport
│   ├── ui/             Download panel
│   └── weread/         Reader client and signing protocol
└── tests/              Unit tests, fixtures, and Safari acceptance
```

## Development

Install the native validation tools and run the checks from the repository root.

```sh
brew install epubcheck jq
bun install --no-save
bun run check
```

Use `bun run dev` for watch builds, `bun run test:coverage` for unit test coverage, and `bun run release` to create `BookExport.zip`. Reload the temporary extension and reader tab after rebuilding.

See [AGENTS.md](AGENTS.md) for development and release requirements, [Safari acceptance](tests/SAFARI.md) for browser testing, and [CHANGELOG.md](CHANGELOG.md) for version history. The WeRead protocol follows the reference behavior in [WeRead Plus](https://github.com/EwenYoung/weread-plus).

## License

[MIT](LICENSE)
