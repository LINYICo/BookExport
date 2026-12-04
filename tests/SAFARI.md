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
- Archive worker startup, extension-origin OPFS isolation, successful writes, quota failure, cancellation, temporary file cleanup, and Blob fallback. Check the reader's Web Inspector console for the archive path. Inspect cancellation during storage initialization, compression, and completion.
- Background worker suspension or disconnection, message fallback, cancellation of pending transfers, and subsequent successful exports.

## Performance validation

Compare the same book and environment before and after changes. Record the commit, tool versions, chapter and resource counts, EPUB size, elapsed time by stage, requests, retries, peak memory, and failures.

Use Web Inspector with an image-heavy book and simultaneous exports in two tabs. Verify pacing, concurrency, reservations, deduplication, fallback, and resource release. Keep signed URLs, cookies, and other private data out of logs.

Report smoke test and installed extension results separately from CI. Complete both before publishing unless the release owner explicitly accepts incomplete browser validation.

## 0.6.0 local validation

Tested on macOS 27.2.1, Safari 27.2 (22625.2.8.11.9), Bun 1.4.5, and EPUBCheck 5.4.0 on December 4, 2026. Safari WebDriver timed out while opening an automation session. The same fixture ran in a regular Safari tab against a loopback server, and its EPUB passed EPUBCheck with warnings treated as failures.

- An illustrated 19-chapter export passed EPUBCheck and opened in Apple Books. Checked chapter navigation, text, and a rendered chart. All 100 images matched the baseline export byte for byte.
- A simultaneous 50-chapter export passed EPUBCheck. Safari reported 34 unavailable resources and blocked redirects.
- A concurrent 31-chapter reader went blank before it produced a file. The 0.6.0 build exported that book from a fresh foreground tab with 29 resources and no EPUBCheck warnings.
- Safari showed cancellation within 460 ms in a second tab. A forced worker termination left one OPFS file. The next archive reclaimed it and preserved a separate file protected by an active lock.

For the 19-chapter sample, measure from **Download EPUB** to the file creation timestamp in Safari Downloads. The `16d6c92` Blob fallback run took about 95 seconds and produced 6,578,515 bytes. The extension-origin OPFS run took about 98 seconds and produced 6,578,228 bytes. Both runs used the same Safari session and default request pacing. Chapter delays vary by design, and one run per build gives no estimate of timing variability.
