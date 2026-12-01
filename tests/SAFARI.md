# Safari acceptance

Use the latest stable Safari on macOS 27 or later. Run `bun run check` before browser testing. Record the macOS and Safari versions, EPUBCheck results, elapsed times for the export scenarios, and any failures.

## WebKit smoke test

Safari WebDriver exercises the download panel and EPUB code with a local fixture. The full extension test uses a separately installed temporary extension and a signed-in WeRead session.

1. In **Safari > Settings > Developer**, enable **Allow remote automation and external agents**. If the driver requires authorization, run `safaridriver --enable`.
2. Start the driver in one terminal.

    ```sh
    safaridriver -p 4444
    ```

3. Run the smoke test from the repository root in another terminal. Install EPUBCheck through Homebrew before running it.

    ```sh
    bun run test:safari
    ```

4. Confirm the fixture passes EPUBCheck with warnings treated as failures, then stop the driver.

If SafariDriver times out while creating a session, finish any active exports, quit Safari, and rerun the smoke test so SafariDriver can launch a fresh session. Safari removes temporary extensions on quit. Load BookExport again for the extension checks.

## Temporary extension

Build with `bun run build` and [load the generated extension](../README.md#installation) in Safari. Sign in to WeRead and use books you have permission to export.

- Open an eligible reader tab and a tab outside WeRead. Confirm the toolbar opens the panel on WeRead, **Download EPUB** is available on eligible reader pages, and the granted permissions suffice for chapter and resource downloads.
- Check light and dark appearance, narrow windows, and page zoom. Test keyboard navigation, focus indicators, Escape, the close button, outside clicks, and reader shortcuts.
- Start an export, close the panel, and reopen it from the toolbar. Confirm the current stage and progress are visible. Check **Cancel download**, **Retry download**, and **Download again** in their corresponding states.
- Export a short book, an illustrated book, and a book with chapter-specific styles. Confirm each file appears in Safari Downloads, validate it with `epubcheck --failonwarnings <path-to-epub>`, and compare chapter order, navigation, links, images, and typography in Apple Books.
- Verify original image URLs including their query strings and confirm image downloads after allowing the resource websites. Deny a resource permission and verify the permission warning, then grant it and retry. Verify the request/reply fallback after a port disconnects before returning a header. Do not record full signed URLs or cookies in shared logs.
- Check placeholders and notices for unavailable resources. Verify blocked redirects and messages for an expired session, a failed request, and resource limits.
- Cancel during chapter retrieval, resource retrieval, and packaging. Retry after cancellation, navigate between books, and reopen the panel. Check Safari Downloads for unexpected files.
- Export simultaneously in two reader tabs and test an image-heavy book. Inspect requests, transfer chunks, memory, and cancellation in Safari Web Inspector.
- Inspect the background service worker after suspension or disconnection. Confirm a new export works and a failed request ends without hanging.

GitHub Actions checks the source, EPUB output, and release archive. Record the WebKit smoke test and temporary extension results separately. Complete the temporary extension checks before publishing.
