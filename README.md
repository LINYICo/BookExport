# BookExport

BookExport is a Safari Web Extension for macOS 27+ that exports WeRead books as EPUB 3 files with chapters, a table of contents, original styles, and available illustrations. It uses your signed-in WeRead session and packages files locally. Export only books you have permission to save.

## Install

1. Use a Safari-compatible release (0.5.0 or later) from [GitHub Releases](https://github.com/LINYICo/BookExport/releases), or build from main with pnpm release. Extract BookExport.zip.
2. Use Safari 27 or later. Enable developer features in Safari Settings > Advanced.
3. In Safari Settings > Developer, choose Add Temporary Extension and select the extracted folder containing manifest.json. Authorize unsigned extensions if prompted.
4. Grant the extension access to WeRead and the supported resource hosts when prompted.

Temporary extensions are removed by Safari when it quits or after 24 hours. Load the extension again when needed. No Xcode project or native app is required. See [Apple's installation instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Export

Sign in to WeRead, open a book, and click BookExport in the Safari toolbar. Select Download EPUB. The download panel displays the current stage and chapter progress. You can close and reopen it to check progress, cancel, retry, or download again. Keep the reader tab open until the EPUB is sent to Safari Downloads.

BookExport exports EPUB-format books as EPUB 3 only. Unavailable images are replaced with placeholders and counted in the result. Resource requests use scoped HTTPS hosts, omit credentials, reject redirects, and have bounded sizes. Chapter requests remain sequential. Explicit server throttling stops the affected download requests; WeRead Retry-After guidance is shown to the user.

## Development

All development tools follow the latest stable release. Homebrew manages EPUBCheck's dependencies.

| Tool | Version |
| --- | --- |
| macOS / Safari / WebKit | Latest (27+) |
| Node.js | Latest (Current) |
| pnpm | Latest |
| TypeScript / Node.js types | Latest |
| Rolldown | Latest |
| Oxlint / Oxfmt | Latest |
| EPUBCheck / jq | Latest |
| Safari Web Inspector / SafariDriver | Latest (system) |
| GitHub Actions | Latest stable releases |

    brew update
    brew install node pnpm epubcheck jq
    brew upgrade node pnpm epubcheck jq
    pnpm install
    pnpm update

All direct development dependencies use the `latest` distribution tag. Commit the updated lockfile after validation. CI first checks the committed lockfile, then resolves the latest tools before running the checks. If CI prints a lockfile diff, refresh and commit it locally after validation. The release archive contains only the manifest and its declared scripts, icons, and license. Dependabot checks npm and GitHub Actions updates daily. The compilation target remains ES2025 and Safari 27 until a newer stable language target is supported. Build output uses native WebKit APIs and has no third-party runtime dependencies.

    pnpm dev
    pnpm build
    pnpm format
    pnpm lint
    pnpm test
    pnpm check
    pnpm release

Load the generated extension/ folder as a temporary extension. Watch mode rebuilds the scripts and static resources; reload the extension and reader after changes. Use Safari Web Inspector to debug the content and background scripts.

The Node tests preserve the original protocol vectors, validate resource policy and cancellation, and run EPUBCheck on generated books. GitHub Actions runs source and EPUB checks on macOS. For real WebKit validation and temporary-extension acceptance, follow [Safari testing](tests/SAFARI.md). The hosted macOS CI job checks the build and EPUB output, but its runner version may differ from macOS 27. Real extension acceptance requires Safari 27+ on macOS 27+.

Run pnpm release to run the checks and package BookExport.zip. Update package.json and CHANGELOG.md before releasing. Use jq to inspect JSON configuration and test responses.

## References

- [WeRead Plus](https://github.com/EwenYoung/weread-plus): original export implementation and reference behavior.
- [WebKit for Safari 27.2](https://webkit.org/blog/18515/webkit-features-for-safari-27-2/)
- [EPUB 3.3](https://www.w3.org/TR/epub-33/)

## License

[MIT](LICENSE)
