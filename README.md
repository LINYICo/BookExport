# BookExport

BookExport is a Safari Web Extension for macOS 27+ that exports WeRead books as EPUB files with chapters, a table of contents, original styles, and available illustrations. It uses your signed-in WeRead session and packages files locally. Export only books you have permission to save.

## Install

1. Use a Safari-compatible release (0.5.0 or later) from [GitHub Releases](https://github.com/LINYICo/BookExport/releases), or build from main with pnpm release. Extract BookExport.zip.
2. Use Safari 27 or later. Enable developer features in Safari Settings > Advanced.
3. In Safari Settings > Developer, choose Add Temporary Extension and select the extracted folder containing manifest.json. Authorize unsigned extensions if prompted.
4. Grant the extension access to WeRead and the supported resource hosts when prompted.

Temporary extensions are removed by Safari when it quits or after 24 hours. Load the extension again when needed. No Xcode project or native app is required. See [Apple's installation instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Export

Sign in to WeRead, open a book, and click BookExport in the Safari toolbar. Select Download EPUB. You can close and reopen the panel to check progress or cancel. Keep the reader tab open until the EPUB is sent to Safari Downloads.

BookExport supports EPUB-format books. Unavailable images are replaced with placeholders and counted in the result. Resource requests use scoped HTTPS hosts, omit credentials, reject redirects, and have bounded sizes.

## Development

Use the latest stable macOS 27+ and Safari, Node.js Current, pnpm, EPUBCheck, and jq. Homebrew manages the dependencies of EPUBCheck.

    brew install node pnpm epubcheck jq
    pnpm install

TypeScript, Rolldown, Oxlint, and Oxfmt are tracked at latest with a committed lockfile. The compilation target is ES2025 and Safari 27. Build output uses native WebKit APIs and has no third-party runtime dependencies.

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
