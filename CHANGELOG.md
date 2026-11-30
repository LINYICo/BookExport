# Changelog

## Unreleased (0.5.0)

- Migrate to a macOS 27+ Safari temporary web extension with native browser APIs.
- Use ES2025 and Safari 27 build targets, bounded Base64 port transport, and cancellable native task yielding.
- Preserve the WeRead protocol, chapter styles, resource budgets, and native ZIP writer.
- Replace the previous browser-specific tooling with macOS CI, Homebrew EPUBCheck and jq, and Safari validation.
- Use system fonts and remove unused platform-specific assets.
- Bound stalled resource transfers, decode Base64 chunks in place, and test cancellation and disconnection.
- Yield during ZIP assembly even when all entries are small; strengthen the Safari fixture and clarify the release requirements.
- Consolidate port cleanup, validate chunk offsets, account for temporary transfer allocations, and cancel exports on page exit.
- Simplify build targets and run independent source checks in macOS CI.
- Skip unnecessary CSS declaration rewrites, release chapter indexes before packaging, and make bounded reads reject promptly even if stream cancellation stalls.
- Resolve Latest development tools in CI and show formatting corrections when checks fail.
- Verify release contents against the manifest, validate transfer limits before allocation, and correct the native Safari image fixture.
- Keep the download panel central to the export workflow, use native progress controls, and display actionable download states.
- Generate EPUB 3 only, simplify macOS filenames, and remove unused resource counters.
- Refine the native Safari download popover, render only while open, isolate reader interactions, and exercise the panel in the WebKit smoke test.
- Overlap stylesheet retrieval with resource discovery, apply the shard interval to stylesheets, fill unused resource slots when reservations are released, and stop further requests on explicit server throttling.
- Correct chapter completion accounting, preserve resource failure reporting during throttled recovery, and improve download panel keyboard focus and live status.
- Reduce protocol decode allocations, skip irrelevant chapter scans during resource recovery, reuse consecutive normalized stylesheets, and use neutral styles when chapter-specific CSS is missing.
- Avoid duplicate resource discovery, unnecessary CSS processing and HTML fallback copies. Store ZIP entries without compression when deflate would enlarge them.
- Consolidate development guidelines in AGENTS.md and sync changed static build inputs independently.

## v0.4.8 - 2026-11-29

- Preserve chapter-specific stylesheets and their relative image and font URLs. Share identical normalized stylesheets across chapters.
- Recover space from decorations on missing images before retrying required illustrations.
- Enter maintenance.

## v0.4.7 - 2026-11-28

- Reclaim space from unused resources before retrying budget-limited downloads. Reevaluate a previously mismatched resource when a later chapter uses its actual type.
- Show a single warning when the book stylesheet cannot be retrieved or decoded. Clear it when a later chapter supplies the stylesheet.

## v0.4.6 - 2026-11-28

### Fixed

- Preserve chapters and illustrations when WeRead returns well-formed markup without the XHTML namespace.

## v0.4.5 - 2026-11-28

### Fixed

- Preserve chapter bodies in WeRead XHTML with external doctypes. Stop exports when a chapter with a positive word count has no usable content.
- Let the popup grow for long book titles and show red errors directly below the title.
- Replace the close button's blue focus ring with a neutral keyboard focus indicator.

### Changed

- Set the popup to 300 px wide and at least 280 px tall, with an 18 px wordmark and 14 px spacing.

## v0.4.4 - 2026-11-28

### Fixed

- Surface actionable export errors while keeping the download panel compact. Explain how to retry when WeRead returns no catalog.
- Keep HTML fallback parsing inert and retain document language, base URLs, and body attributes.
- Export valid zero-word and image-only chapters, retain section headings, and resolve shared chapter URLs by fragment.
- Release incompatible resource bytes promptly and retain usable CSS layers and font sources.

### Tests

- Verify parsing and redirects against a controlled HTTPS server in Chrome.
- Stress the resource budget with an incompatible response and add a two-tab benchmark.

## v0.4.3 - 2026-11-28

### Changed

- Use a bundled Teko wordmark in a narrower download panel.
- Show progress without chapter-count text and use in-place completion and retry states.
- Skip the final resource cooldown once every request has started.

## v0.4.2 - 2026-11-28

### Fixed

- Preserve the contents and language of HTML chapters when XHTML parsing fails.
- Preserve links to unavailable illustrations and retain working CSS image candidates.
- Include only referenced resources in the exported EPUB.

### Changed

- Build to `extension/` and replace the root `BookExport.zip` on each release.
- Consolidate project history in this changelog.
- Yield during large ZIP checksums and assemble large entries incrementally.

### Tests

- Exercise simultaneous tabs, Service Worker termination, packaging cancellation, and the full-book resource limit in Chrome.
- Add repeatable Chrome benchmarks for shared and large image resources.

## v0.4.1 - 2026-11-28

### Changed

- Download chapter resources in parallel through a bounded queue and reuse resources across chapters.
- Release chapter documents sooner and bound memory used by chapter text and downloaded resources.
- Preserve EPUB language, nested contents, internal links, SVG, and MathML.
- Report unavailable resources when handing the EPUB off to Chrome.

### Fixed

- Cancel pending and active work when a download is cancelled or the reader navigates.
- Normalize filenames and validate EPUB ZIP entries.

### Security

- Allow direct requests to approved resource hosts without credentials and reject redirects.
- Enforce response size limits and remove unsafe markup and styles.

## v0.4.0 - 2026-11-28

### Changed

- Build strict TypeScript with Rolldown and a reproducible pnpm lockfile.
- Use a native popover with system theme support and an accessible progress bar.
- Transfer image bytes directly, deduplicate images across chapters, and bound concurrent downloads.
- Package EPUBs as blobs with native compression and cancellation.

### Tests

- Check formatting, lint, and TypeScript in CI.
- Verify the built extension and validate the downloaded EPUB in Chrome.

## v0.3.0 - 2026-11-28

### Fixed

- Omit the creator field when WeRead provides no author.
- Time out stalled reader and chapter requests after 20 seconds and show how to retry the download.

### Tests

- Download a complete EPUB in Chrome and validate it with EPUBCheck in CI.
- Cover timeouts while waiting for the reader and while reading a chapter response.

## v0.2.0 - 2026-11-27

### Changed

- Open the download panel in the WeRead reader when the toolbar action is clicked.
- Keep downloads running when the panel closes. Reopen it to check progress or cancel.
- Show animated progress for chapter downloads and EPUB packaging. Remove the WeRead suffix from the displayed book title.

### Fixed

- Cancel in-flight reader and image requests and interrupt retry waits before restarting an export.

### Build and tests

- Run EPUB unit tests and a Chrome download smoke test in GitHub Actions.
- Publish an installable extension ZIP with the upstream MIT license.

## v0.1.0 - 2026-11-27

- Released BookExport as a WeRead EPUB download extension with no third-party npm dependencies.
- Added a toolbar download interface with chapter progress and cancellation.
