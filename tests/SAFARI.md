# Safari acceptance

Run `bun run check` before browser testing. The automated checks do not exercise an installed extension or signed-in WeRead session.

## Reference fixtures

Preserve the response shards in `tests/fixtures/` and signing vectors in `tests/unit/epub-export.test.ts`. Consult [finlater/weread.koplugin](https://github.com/finlater/weread.koplugin) and [WeRead Plus](https://github.com/EwenYoung/weread-plus) before changing the protocol. The original vectors were generated on August 30, 2026, using the local reference script `.scratch/epub-export/ref/fetch_weread_epub.py`. Shard MD5 prefixes detect transcription errors.

## WebKit smoke test

1. Enable **Allow remote automation and external agents** in **Safari > Settings > Developer**. Run `safaridriver --enable` if authorization is required.
2. Start Safari WebDriver.

    ```sh
    safaridriver -p 4444
    ```

3. Run `bun run test:safari` from the repository root.
4. Confirm the local panel and EPUB fixture pass, including EPUBCheck with warnings treated as failures. Stop the driver.

If session creation times out, finish active exports, quit Safari, and retry. Reload the temporary extension afterward.

## Temporary extension

Follow [installation and usage](../README.md#installation), then verify:

- Toolbar availability, light and dark appearance, narrow windows, zoom, keyboard navigation, Escape, outside clicks, and reader shortcuts.
- Short, illustrated, and chapter-styled books in Safari Downloads and Apple Books. Run `epubcheck --failonwarnings <path-to-epub>` and compare chapters, navigation, links, illustrations, and typography.
- Denied and granted website permissions, original CDN query strings, missing-resource placeholders, blocked redirects, server rate limits, and expired sessions.
- Panel reopening, cancellation during each export stage, retry, reader navigation, and absence of unexpected downloads.
- Dedicated archive worker startup, extension-origin OPFS isolation, successful and cancelled archive writes, quota failure, cleanup, and the Blob fallback. Confirm which path runs using Web Inspector. Check cancellation while storage opens, during compression, and after archive completion; verify that a subsequent export succeeds.
- Background worker disconnection or suspension, message fallback, cancellation of pending transfers, and subsequent successful exports.

## Performance validation

Compare the same book and environment before and after changes. Record the commit, tool versions, chapter and resource counts, EPUB size, elapsed time by stage, requests, retries, peak memory, and failures.

Use Safari Web Inspector with an image-heavy book and simultaneous exports in two tabs. Verify request pacing, concurrency, reservations, deduplication, fallback, and resource release. Keep signed URLs, cookies, and other private data out of shared logs.

Complete the smoke test and temporary extension checks before publishing. Report browser results separately from CI.
