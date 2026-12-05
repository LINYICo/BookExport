# Safari acceptance

Run `bun run check` before browser testing. CI validates fixtures, resource messages, types, formatting, EPUB files, and extension packaging; it does not exercise an installed extension or signed-in WeRead session.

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
- Local EPUB generation, cancellation during compression and packaging, and successful browser delivery.
- Background suspension or disconnection, cancellation of pending resource messages, and subsequent successful exports.

## Performance validation

Compare the same book and environment before and after changes. Record the commit, tool versions, chapter and resource counts, EPUB size, elapsed time by stage, requests, retries, peak memory, and failures.

Use Web Inspector with an image-heavy book and simultaneous exports in two tabs. Verify pacing, concurrency, reservations, deduplication, and resource release. Keep signed URLs, cookies, and other private data out of logs.

Report smoke test and installed extension results separately from CI. Complete both before publishing unless the release owner explicitly accepts incomplete browser validation.

## 0.6.0 local validation

Tested on macOS 27.2.1, Safari 27.2 (22625.2.8.11.9), Bun 1.4.5, and EPUBCheck 5.4.0 on December 4, 2026. Safari WebDriver timed out while opening an automation session. The same fixture ran in a regular Safari tab against a loopback server, and its EPUB passed EPUBCheck with warnings treated as failures.

- An illustrated 19-chapter export passed EPUBCheck and opened in Apple Books. Checked chapter navigation, text, and a rendered chart. All 100 images matched the baseline export byte for byte.
- A simultaneous 50-chapter export passed EPUBCheck. Safari reported 34 unavailable resources and blocked redirects.
- A concurrent 31-chapter reader went blank before it produced a file. The 0.6.0 build exported that book from a fresh foreground tab with 29 resources and no EPUBCheck warnings.
- Safari showed cancellation within 460 ms in a second tab. A forced worker termination left one OPFS file. The next archive reclaimed it and preserved a separate file protected by an active lock.

For the 19-chapter sample, measure from **Download EPUB** to the file creation timestamp in Safari Downloads. The `16d6c92` Blob fallback run took about 95 seconds and produced 6,578,515 bytes. The extension-origin OPFS run took about 98 seconds and produced 6,578,228 bytes. Both runs used the same Safari session and default request pacing. Chapter delays vary by design, and one run per build gives no estimate of timing variability.

## Local ZIP comparison

Measured on Linux with Node.js 22.16.0 on December 5, 2026. The ZIP and I/O sources for `c1aa5f3` and `54acabf` matched their Git blob hashes. Each comparison used three runs per version with alternating version order, identical deterministic input bytes, and a fixed ZIP timestamp. Timing covers ZIP construction only. Peak RSS is the process maximum through ZIP construction, including input allocation. These are synthetic component measurements, not installed Safari or WeRead results.

| Input profile                                           | Earlier median time | Later median time | Earlier peak RSS | Later peak RSS |
| ------------------------------------------------------- | ------------------: | ----------------: | ---------------: | -------------: |
| Mixed, 297 entries, 89.54 MiB (`c1aa5f3` to `54acabf`)  |           516.07 ms |         593.23 ms |       256.09 MiB |     255.20 MiB |
| Compression, 9 entries, 64 MiB (`c1aa5f3` to `54acabf`) |          1284.77 ms |        1225.38 ms |       198.29 MiB |     194.79 MiB |
| Mixed (`54acabf` to small-entry Blob refinement)        |           524.23 ms |         510.87 ms |       255.35 MiB |     256.20 MiB |
| Compression (`54acabf` to small-entry Blob refinement)  |          1285.44 ms |        1255.26 ms |       201.07 MiB |     197.93 MiB |

The mixed profile contains the mimetype entry, 100 repetitive UTF-8 chapter files, 192 stored 256 KiB resources, and four stored 8 MiB resources. The compression profile contains the mimetype entry and eight 8 MiB files with half repetitive bytes and half deterministic pseudorandom bytes. Output SHA-256 matched across versions for each profile, and Python ZIP CRC checks passed. Ten alternating cancellation and successful archive cycles also passed for the small-entry Blob refinement. The small sample and timing variation do not establish a reliable browser performance improvement. Installed Safari acceptance remains required.
