# BookExport

BookExport is a temporary Safari Web Extension for macOS that exports EPUB-format books from [WeRead](https://weread.qq.com/) as EPUB 3 files. It uses your signed-in WeRead session and packages each file locally.

## Features

- Export chapters, a linked table of contents, chapter styles, and available illustrations.
- Follow progress in the download panel. Close and reopen it while an export runs, or use **Cancel download** to stop the export.
- Get a summary when the EPUB is ready, including a count of unavailable resources. The EPUB includes placeholders for missing illustrations.

## Requirements

Use macOS 27 or later, Safari 27 or later, and a WeRead account with access to the book. BookExport supports EPUB-format books. Export only books you have permission to save.

## Installation

The Safari build is available from the `main` branch. Published releases through `v0.4.8` target Chromium.

1. Install the build tools with Homebrew, then build the extension from the [source repository](https://github.com/LINYICo/BookExport).

    ```sh
    brew install bun
    git clone https://github.com/LINYICo/BookExport.git
    cd BookExport
    bun install --no-save
    bun run build
    ```

2. In Safari, open **Safari > Settings > Advanced** and enable **Show features for web developers**.
3. In **Safari > Settings > Developer**, choose **Add Temporary Extension…** and select the generated `extension/` folder. Approve the unsigned extension when prompted.
4. Enable BookExport in **Safari > Settings > Extensions** if needed, and grant access to WeRead and the supported resource hosts when Safari asks.

Safari removes temporary extensions after 24 hours or when you quit Safari. Repeat the installation when needed. See [Apple’s temporary extension instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Usage

1. Sign in to WeRead and open the book in its web reader.
2. Click **BookExport** in the Safari toolbar, then click **Download EPUB**.
3. Keep the reader tab open until the EPUB appears in Safari Downloads. If a download fails, follow the message in the panel and use **Retry download**.

## Tech stack

| Category           | Technology                | Details                                                         |
| ------------------ | ------------------------- | --------------------------------------------------------------- |
| Browser            | Safari Web Extensions     | Manifest V3, a content script, and a background service worker  |
| Language and build | TypeScript, Bun, Rolldown | Strict TypeScript with ES2025 and Safari 27 targets             |
| File format        | EPUB 3, Web Streams API   | XHTML navigation and local ZIP assembly with native compression |

## Architecture

```mermaid
flowchart TD
    Toolbar["Safari toolbar"] --> Background["Background service worker"]
    Background -->|Toggle panel| Reader["WeRead content script and download panel"]
    Reader --> Export["Export task"]
    Export -->|Signed-in chapter and stylesheet requests| WeRead["WeRead"]
    Export <-->|Bounded resource port| Background
    Background -->|Credential-free HTTPS requests| Hosts["Approved resource hosts"]
    Export --> EPUB["EPUB 3 builder"]
    EPUB --> Downloads["Safari Downloads"]
```

The service worker handles resource downloads for approved HTTPS hosts. It omits credentials, rejects redirects, and enforces response size limits. Images that require a redirect or lack a usable download URL appear as placeholders. Grant the requested resource website permissions when opening the panel; missing permissions are reported separately. The background fetches the original image source and supports bounded chunked request/reply messages if a resource port disconnects before responding. The extension has zero third-party runtime dependencies. The WeRead protocol follows the reference behavior in [WeRead Plus](https://github.com/EwenYoung/weread-plus).

## Project structure

```text
.
├── public/               Extension manifest and icons
├── scripts/              Build and release scripts
├── src/
│   ├── background.ts     Toolbar action and resource requests
│   ├── content.ts        Reader and panel lifecycle
│   ├── export.ts         Download coordination and cancellation
│   ├── epub/             Chapter preparation, XHTML, CSS, metadata, and ZIP packaging
│   ├── safari/           Browser API types and port transport
│   ├── ui/               Download panel
│   └── weread/           WeRead client and signing protocol
└── tests/                Bun tests, Safari fixture, and acceptance guide
```

## Development

Use the latest stable Bun release. Bun runs development scripts, manages packages, and runs unit tests. Rolldown, Oxlint, Oxfmt, and tsrs are development dependencies. The extension has no runtime package dependencies. Install EPUBCheck for the tests and `jq` for JSON inspection. Run the project checks from the repository root.

```sh
brew install epubcheck jq
bun install --no-save
bun run check
```

Run `bun run test:coverage` to collect unit test coverage. Use `bun update --latest --no-save` to refresh installed dependencies. Direct dependencies use the latest stable release, except for the official tsrs beta until its stable release. No lockfile is committed. Checks reject other prerelease development dependencies.

Run `bun run dev` to rebuild on changes. Reload the temporary extension and reader tab to pick up the new build. Use Safari Web Inspector to inspect the content script and background service worker.

Follow the [Safari acceptance guide](tests/SAFARI.md) before publishing. See [repository instructions](AGENTS.md) for toolchain and release details and the [changelog](CHANGELOG.md) for version history.

## License

[MIT](LICENSE)
