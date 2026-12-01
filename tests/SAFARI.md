# Safari acceptance

Use the latest stable Safari on macOS 27 or later. Run `bun run check` first. The automated checks do not exercise the installed extension or a signed-in WeRead session.

## Reference fixtures

Preserve the WeRead response shards and signing vectors in `tests/fixtures/` and `tests/unit/epub-export.test.ts`. The protocol references [finlater/weread.koplugin](https://github.com/finlater/weread.koplugin) and [WeRead Plus](https://github.com/EwenYoung/weread-plus). The original signing vectors were generated on August 30, 2026, with the local reference script `.scratch/epub-export/ref/fetch_weread_epub.py`. The payload is derived from the shards to avoid duplicating the fixture; their MD5 prefixes detect transcription errors.

## WebKit smoke test

Safari WebDriver runs the local download panel and EPUB fixture without installing the extension.

1. Enable **Allow remote automation and external agents** in **Safari > Settings > Developer**. Run `safaridriver --enable` if authorization is required.
2. Start the driver.

    ```sh
    safaridriver -p 4444
    ```

3. From the repository root, run the smoke test.

    ```sh
    bun run test:safari
    ```

4. Confirm EPUBCheck passes with warnings treated as failures, then stop the driver.

If session creation times out, finish active exports, quit Safari, and retry. Reload the temporary extension afterward.

## Temporary extension

Build and load the extension using [README.md](../README.md#installation). Sign in to WeRead and choose books you have permission to export.

- Verify the toolbar and panel on eligible reader pages and other tabs. Check light and dark appearance, narrow windows, zoom, keyboard focus, Escape, outside clicks, and reader shortcuts.
- Export a short book, an illustrated book, and a book with chapter-specific styles. Confirm the files appear in Safari Downloads, pass `epubcheck --failonwarnings <path-to-epub>`, and preserve chapter order, navigation, links, illustrations, and typography in Apple Books.
- Deny and then grant resource website access. Verify permission warnings, original CDN query strings, missing-resource placeholders, and blocked redirects. Confirm server rate limits halt requests and expired sessions show recovery guidance.
- Close and reopen the panel during an export. Cancel during chapter retrieval, resource retrieval, and packaging. Retry, navigate between books, and check for unexpected downloads.
- Disconnect or suspend the background worker. Verify the message fallback after a port fails before its response, cancellation of pending transfers, and successful subsequent exports.

## Performance validation

Compare the same book and environment before and after each optimization. Record macOS, Safari, Bun, and EPUBCheck versions, test commit, chapter and resource counts, EPUB size, elapsed time, stage durations, requests, retries, and peak memory. Record errors and skipped checks separately.

Use Safari Web Inspector to test an image-heavy book and simultaneous exports in two reader tabs. Check request pacing, concurrency, memory reservations, repeated URLs, transport fallback, and release of resources. Preserve the server's rate limits. Do not record signed URLs, cookies, or other private data in shared logs.

Complete the smoke test and temporary extension checks before publishing. Report the actual results separately from the automated CI results.
