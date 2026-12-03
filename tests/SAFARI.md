# Safari acceptance

Run `bun run check` before browser testing. CI validates fixtures, simulated worker and OPFS behavior, types, formatting, EPUB files, and extension packaging; it does not exercise an installed extension or signed-in WeRead session.

## Reference fixtures

Preserve the response shards in `tests/fixtures/` and signing vectors in `tests/unit/epub-export.test.ts`. Consult [finlater/weread.koplugin](https://github.com/finlater/weread.koplugin) and [WeRead Plus](https://github.com/EwenYoung/weread-plus) before changing the protocol. The original vectors were generated on August 30, 2026. Shard MD5 prefixes detect transcription errors.

## WebKit smoke test

1. Enable **Allow remote automation and external agents** in **Safari > Settings > Developer**. Run `safaridriver --enable` if authorization is required.
2. Start Safari WebDriver with `safaridriver -p 4444`.
3. Run `bun run test:safari` from the repository root.
4. Confirm the panel and EPUB fixture pass, including EPUBCheck with warnings treated as failures. Stop the driver.

If session creation times out, finish active exports, quit Safari, and retry. Reload the temporary extension afterward.

## Installed extension

Follow the [installation and usage instructions](../README.md#installation). Test the following in Safari:

- Toolbar access, light and dark appearance, narrow windows, zoom, keyboard navigation, Escape, outside clicks, and reader shortcuts.
- Short, illustrated, and chapter-styled books. Open the downloaded EPUB in Apple Books, run `epubcheck --failonwarnings book.epub`, and compare chapters, navigation, links, illustrations, and typography.
- Granted and denied website permissions, original CDN URLs, missing resources, blocked redirects, rate limits, and expired sessions.
- Panel reopening, cancellation in each export stage, retry, reader navigation, and absence of unexpected downloads.
- Archive worker startup, extension-origin OPFS isolation, successful writes, quota failure, cancellation, temporary file cleanup, and Blob fallback. Inspect which path runs with Web Inspector, including cancellation during storage initialization, compression, and completion.
- Background worker suspension or disconnection, message fallback, cancellation of pending transfers, and subsequent successful exports.

## Performance validation

Compare the same book and environment before and after changes. Record the commit, tool versions, chapter and resource counts, EPUB size, elapsed time by stage, requests, retries, peak memory, and failures.

Use Web Inspector with an image-heavy book and simultaneous exports in two tabs. Verify pacing, concurrency, reservations, deduplication, fallback, and resource release. Keep signed URLs, cookies, and other private data out of logs.

Report smoke test and installed extension results separately from CI. Complete both before publishing unless the release owner explicitly accepts incomplete browser validation.
