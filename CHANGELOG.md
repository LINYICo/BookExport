# Changelog

Dates use Asia/Shanghai. The 0.3.0 release published shortly after midnight on November 28 in that time zone. Version 0.1.0 is a Git tag without a corresponding GitHub Release, so its date comes from the tag.

## Unreleased

**Compatibility change.** Build and load BookExport as a temporary extension on macOS 27 or later with Safari 27 or later. The Safari migration is in development for 0.5.0. See the [installation instructions](README.md#installation).

### Improvements

- Migrate development, package management, and unit tests to Bun; use stable Oxlint type-aware linting and TypeScript project checks.
- Keep export controls in a native Safari panel with accessible progress, keyboard focus, and clear cancellation, retry, and completion states.
- Generate EPUB 3 with XHTML navigation and use neutral styling when missing chapter styles cannot be inferred safely.
- Report WeRead rate limits and display the server’s retry guidance when available.

### Optimizations

- Overlap stylesheet retrieval with resource discovery and use available download slots as resource reservations are freed.
- Reduce allocation and repeated work when decoding WeRead responses, normalizing styles, finding referenced resources, and preparing chapters.
- Store ZIP entries without compression when deflate would make them larger.

### Fixes

- Count completed chapters accurately and retain resource failure details when the server throttles recovery requests.
- Cancel exports when the reader navigates away or closes, and terminate stalled transfers and response reads promptly.
- Preserve relative chapter links and resources when a chapter declares an XML base on both the document root and body.
- Preserve cross-chapter links and skip invalid resource requests when WeRead provides EPUB filenames without source document URLs.
- Use approved image URLs from WeRead’s deferred image markup when the original source points to a relative placeholder.

### Security

- Limit resource requests to authorized reader frames. Validate transfer offsets and sizes before accepting data or allocating buffers.

### Removed

- Remove Chromium support from the current build and drop the legacy NCX navigation file from exported EPUBs.

## 0.4.8 - 2026-11-29

### Optimizations

- Share identical normalized stylesheets across chapters.

### Fixes

- Preserve chapter-specific stylesheets and resolve relative image and font URLs against each stylesheet’s source.
- Reclaim bytes from decorations on unavailable images to retry required illustrations. Restore the decorations when their parent image becomes available.

## 0.4.7 - 2026-11-28

### Fixes

- Reclaim bytes from unreferenced resources and retry eligible downloads within the resource budget.
- Reevaluate shared URLs when a later chapter references a resource using its actual type.
- Show a single warning when the original stylesheet cannot be retrieved or decoded. Clear the warning if a later request supplies the stylesheet.

## 0.4.6 - 2026-11-28

### Fixes

- Preserve chapters and illustrations when well-formed WeRead markup omits the XHTML namespace.

## 0.4.5 - 2026-11-28

### Improvements

- Let the download panel expand for long book titles, place errors below the title, and give the close button a neutral keyboard focus indicator.

### Fixes

- Preserve chapter bodies in WeRead XHTML with external doctypes. Stop the export when a chapter with a positive word count has no usable content.

## 0.4.4 - 2026-11-28

### Improvements

- Explain how to retry when WeRead returns no chapter catalog and keep download errors visible in the panel.

### Optimizations

- Release incompatible resource data promptly so it does not occupy the download budget.

### Fixes

- Preserve document language, base URLs, and body attributes when falling back to HTML parsing.
- Export valid zero-word and image-only chapters, preserve section headings, and resolve shared chapter URLs by fragment.
- Preserve usable CSS layers and font sources when some resources are unavailable.

### Security

- Keep fallback HTML parsing inert.

## 0.4.3 - 2026-11-28

### Improvements

- Use a narrower download panel with a bundled Teko wordmark.
- Show completion and retry in the same panel and use a progress bar without chapter-count text.

### Optimizations

- Skip the final resource cooldown once all queued requests have started.

## 0.4.2 - 2026-11-28

### Improvements

- Build the extension into `extension/` and package it as `BookExport.zip`.

### Optimizations

- Include only referenced resources in the EPUB, assemble large ZIP entries incrementally, and yield during large checksums to keep cancellation responsive.

### Fixes

- Preserve chapter contents and language when XHTML parsing falls back to HTML.
- Preserve links to unavailable illustrations and retain working CSS image candidates.

## 0.4.1 - 2026-11-28

### Improvements

- Preserve EPUB language metadata, nested navigation, internal links, SVG, and MathML.
- Report unavailable resources when handing the EPUB off to Chrome.

### Optimizations

- Download chapter resources through a bounded parallel queue, reuse resources across chapters, and release chapter documents sooner.

### Fixes

- Stop pending and active work when the user cancels or navigates away from the reader.
- Normalize filenames and validate EPUB ZIP entries.

### Security

- Restrict resource requests to approved hosts, omit credentials, reject redirects, and enforce response size limits.
- Remove unsafe markup and styles from exported content.

## 0.4.0 - 2026-11-28

### Improvements

- Use a native download popover that follows the system theme and exposes an accessible progress bar.

### Optimizations

- Transfer image bytes directly, deduplicate images across chapters, and limit concurrent downloads.
- Package EPUBs as blobs using native compression and support cancellation during packaging.

## 0.3.0 - 2026-11-28

### Fixes

- Omit creator metadata when WeRead provides no author.
- Time out stalled reader and chapter requests after 20 seconds and explain how to retry the download.

## 0.2.0 - 2026-11-27

### Improvements

- Open the download panel inside the reader from the toolbar. Keep exports running when the panel closes so users can reopen it to check progress or cancel.
- Show progress for chapter downloads and EPUB packaging, and remove the WeRead suffix from the displayed book title.

### Fixes

- Cancel active reader and image requests and interrupt retry waits before restarting an export.

## 0.1.0 - 2026-11-27

### Features

- Export WeRead EPUB books through a browser extension with no third-party npm dependencies.
- Start downloads from the toolbar and track chapter progress or cancel from the download panel.
