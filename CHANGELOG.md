# Changelog

Dates use Asia/Shanghai. Version 0.1.0 has a Git tag rather than a GitHub Release.

## Unreleased

### Improvements

- Report resource failure counts by cause without exposing resource URLs.

### Optimizations

- Reuse chapter parsers, move detached chapter nodes without deep copies, and decode reader response chunks directly.
- Overlap the chapter pacing interval with local stylesheet and resource processing.
- Reuse canonical resource and chapter lookups and remove redundant diagnostics.
- Avoid constructing separate Blob objects for small ZIP entries while preserving bounded compression.
- Refresh the reader session periodically and regenerate signed requests after renewal.
- Include the first resource chunk in the initial reply and release completed sessions immediately.
- Package compressed chunks directly into Blob parts and release consumed chapter and asset buffers.
- Skip budget recovery scans when no resource can receive a larger allowance.
- Use lazy iteration for resource kinds and chapter headings.
- Avoid rewriting already normalized stylesheets without resource references during packaging.
- Reuse the reader response decoder and avoid copying parsed metadata.
- Hash complete chapter blocks directly and allocate padding only for the final blocks.
- Reuse chapter signing timestamps and document attribute filters.
- Share stylesheets without external references across chapter URLs and avoid redundant language scans.
- Use a single bounded resource message transport and remove the redundant Port implementation.
- Keep stylesheet and resource tracking with each chapter.
- Simplify WeRead protocol encoding.
- Generate EPUB files directly with the existing Blob writer, removing archive frames, worker sessions, and temporary OPFS files.
- Reuse resource budget recovery, chapter stylesheet processing, and shared ZIP header fields.

### Fixes

- Preserve file-backed parent chapters, retry missing chapter shards, and reject invalid checksums.
- Preserve responsive picture sources and resolve archive chapter links alongside canonical URLs.
- Wait for shared transfer capacity instead of dropping resources during concurrent exports.
- Reject fragment-only resource references without requesting chapter documents.
- Restore lazy DOM initialization for reader failures.
- Preserve approved responsive illustration URLs when the original image source is unavailable.
- Resolve deferred illustrations against approved chapter bases and preserve canonical CDN addresses when catalog entries contain relative archive paths.

## 0.6.0 - 2026-12-04

### Improvements

- Run EPUB packaging in a dedicated worker started by an extension-origin frame, with an authenticated channel from the reader.

### Optimizations

- Stop ZIP compression when its output cannot be smaller than the original entry.

### Fixes

- Remove WeRead image activation attributes and misplaced HTML titles so exported chapters pass EPUB validation.
- Validate archive worker messages, reject premature completion, and honor cancellation between ZIP writes.
- Avoid creating OPFS files for cancelled exports and attempt cleanup without replacing the original export result.
- Remove abandoned OPFS archives when the next export starts and protect active archives with file locks.

## 0.5.0 - 2026-12-03

**Compatibility change.** BookExport now requires macOS 27 or later and Safari 27 or later. Install the Safari extension using the [installation instructions](https://github.com/LINYICo/BookExport/blob/main/README.md#installation).

### Improvements

- Add a native Safari download panel with progress, cancellation, retry, and completion states.
- Generate EPUB 3 navigation, preserve chapter links, and use neutral styling when the original stylesheet cannot be recovered.
- Stream ZIP entries through an extension-origin worker into OPFS when available, with an in-memory archive fallback.
- Report unavailable resources, denied permissions, blocked redirects, and rate limits.

### Optimizations

- Overlap chapter retrieval with resource downloads, reuse shared resources and stylesheets, and release unused resource indexes before packaging.
- Store ZIP entries without compression when deflate increases their size.
- Adopt official TypeScript 7 and Go-based type-aware linting alongside Bun, Rolldown, and Oxc.

### Fixes

- Preserve original CDN URLs, deferred illustrations, resource bases, and catalog references.
- Share background transfer limits across both messaging transports and retain reservations until cancelled requests settle.
- Fall back to bounded request/reply transfers when the resource port fails before responding.
- Cancel stalled exports when the reader navigates away, reject late archive results, and avoid restarting a failed archive worker in the same reader session.

### Security

- Validate resource origins, website permissions, sender identity, response sizes, and transfer boundaries.
- Restrict OPFS writes to the extension origin and exclude development dependencies from runtime bundles.

### Removed

- Remove Chromium support and legacy NCX navigation.

**Validation.** Automated checks cover protocol fixtures, resource handling, EPUB validation, and extension packaging. Installed Safari acceptance, signed-in WeRead downloads, and the OPFS worker path remain unverified.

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
