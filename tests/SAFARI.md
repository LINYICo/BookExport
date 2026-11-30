# Safari acceptance

Run pnpm check first. Test on macOS 27+ with the latest stable Safari. The browser-core smoke test uses actual Safari through WebDriver; it does not install or exercise the extension.

## Native WebKit smoke test

Enable Develop > Allow Remote Automation in Safari. If needed, run safaridriver --enable. Start safaridriver -p 4444 in a terminal, then run pnpm test:safari. The test builds a fixture with the project target, exercises the native download panel and EPUB code in Safari, and validates the resulting EPUB using the Homebrew epubcheck executable. Stop the driver afterward.

## Temporary extension

Load extension/ through Safari Settings > Developer > Add Temporary Extension. Test only books you have permission to export.

- Verify the toolbar opens the panel only on WeRead and that the reader, CDN, and download permissions are sufficient.
- Check the existing layout in light and dark appearance, narrow windows, page zoom, and keyboard navigation. Verify Escape, the close button, outside clicks, focus outlines, and reader shortcuts.
- Close the panel during export and reopen it from the toolbar. Confirm the current stage and progress appear immediately, cancellation and retry work, and completed exports offer Download again.
- Export a short book, a book with illustrations, and a book with separate chapter styles. Check the EPUB with epubcheck --failonwarnings and open it in Apple Books; compare chapter order, hierarchy, links, images, and typography.
- Verify missing-resource placeholders, blocked redirects, and messages for session expiry, network failures, and resource limits.
- Cancel during chapter retrieval, resource retrieval, and packaging. Retry after cancellation. Navigate between books and close/reopen the panel. Confirm no stale task downloads.
- Test simultaneous exports in two reader tabs and an image-heavy book. Observe requests, transfer chunks, memory and cancellation in Web Inspector. Record Safari and macOS versions, EPUBCheck results, elapsed time, and any failures.
- Inspect the background service worker after suspension or disconnection; verify a new export works and a failed request does not hang.
- Verify that the EPUB appears in Safari Downloads. A completed panel alone is not proof of a successful download.

The hosted CI runner may use an older macOS version. The browser automation session is separate from the user's Safari profile. Full extension acceptance remains a manual release gate; do not claim it has passed based only on the Node or WebDriver smoke tests.
