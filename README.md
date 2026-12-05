# BookExport

BookExport is a temporary Safari Web Extension that exports EPUB-format books from [WeRead](https://weread.qq.com/) using your signed-in reader session. It creates EPUB 3 files locally.

## Features

- Preserve chapters, nested navigation, internal links, styles, illustrations, and available fonts.
- Track progress, cancel downloads, and reopen the panel while an export runs.
- Reuse shared resources and report missing assets, denied permissions, and rate limits.

## Requirements

Use macOS 27 or later, Safari 27 or later, and a WeRead account with access to the book. Export only books you have permission to save.

## Installation

1. Download `BookExport.zip` from [GitHub Releases](https://github.com/LINYICo/BookExport/releases) and extract it into a folder.
2. Enable **Show features for web developers** in **Safari > Settings > Advanced**.
3. Choose **Add Temporary Extension…** in **Safari > Settings > Developer**, select the extracted folder containing `manifest.json`, and approve the unsigned extension.
4. Enable BookExport in **Safari > Settings > Extensions** and grant access to WeRead.

Safari removes temporary extensions after 24 hours or when Safari quits. Repeat the installation as needed. See [Apple's instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Usage

1. Sign in to WeRead and open an EPUB-format book in its web reader.
2. Click **BookExport** in the Safari toolbar, grant the requested website access, and click **Download EPUB**.
3. Keep the reader tab open until the EPUB appears in Safari Downloads.

If an export fails, follow the panel's guidance and click **Retry download**. Check website access in Safari Settings if resources are missing. Unavailable illustrations appear as placeholders.

## Tech stack

| Category    | Technology              | Details                       |
| ----------- | ----------------------- | ----------------------------- |
| Browser     | Safari Web Extensions   | Manifest V3 and native APIs   |
| Language    | TypeScript              | Strict typing and ES2025      |
| Development | Bun, Rolldown, Oxc      | Build, tests, and code checks |
| Storage     | Blob                    | Local EPUB generation         |
| File format | EPUB 3, Web Streams API | XHTML and ZIP packaging       |

## Architecture

```mermaid
flowchart TD
    Toolbar["Safari toolbar"] --> Background["Background service worker"]
    Background --> Reader["Reader content script and panel"]
    Reader --> Export["Export pipeline"]
    Export -->|Chapters and stylesheets| WeRead["WeRead"]
    Export <-->|Bounded resource messages| Background
    Background -->|Authorized HTTPS requests| CDN["Resource hosts"]
    Export --> EPUB["EPUB preparation"]
    EPUB --> Blob["Local EPUB archive"]
    Blob --> Downloads["Safari Downloads"]
```

The export pipeline overlaps resource downloads with chapter retrieval, deduplicates shared resources, and keeps chapter and resource staging within memory budgets. The resource transport includes the first bounded chunk in its initial reply and shares a transfer budget across readers. Requests wait in a bounded queue when capacity is temporarily unavailable. Reader sessions refresh periodically and after renewal rather than before every chapter.

The reader builds the EPUB directly with native Blob and compression APIs. Compression stops when the output reaches the original entry size. Packaging uses compressed chunks directly, releases consumed inputs, yields periodically, and honors cancellation.

## Project structure

```text
.
├── public/                Manifest and icons
├── scripts/               Development and release tools
├── src/
│   ├── background.ts      Toolbar and resource authorization
│   ├── content.ts         Reader and panel lifecycle
│   ├── export.ts          Export pipeline and state
│   ├── assets.ts          Resource queue and memory budget
│   ├── resource.ts        Resource validation and retrieval
│   ├── io.ts              Bounded reads and cancellable waits
│   ├── text.ts            Text and XML utilities
│   ├── epub/              Chapter preparation and archive writing
│   ├── safari/            Extension APIs and resource transport
│   ├── ui/                Download panel
│   └── weread/            Reader client and signing protocol
└── tests/                 Tests, fixtures, and acceptance guide
```

## Development

Install the tools, clone the repository, and run the checks.

```sh
brew install bun epubcheck jq
git clone https://github.com/LINYICo/BookExport.git
cd BookExport
bun install --no-save
bun run check
```

Load the generated `extension/` folder using the installation instructions. Use `bun run dev` for watch builds and reload the extension and reader tab after rebuilding.

See [AGENTS.md](AGENTS.md) for development and release requirements, [Safari acceptance](tests/SAFARI.md) for browser validation, and [CHANGELOG.md](CHANGELOG.md) for version history.

## License

[MIT](LICENSE)
