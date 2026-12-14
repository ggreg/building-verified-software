# Building Verified Software

A static library for **Dependent Types for Engineers** and **Formal Verification for Engineers**, with a searchable chapter index and 28 cross-book engineering problems. Each problem includes three progressive hints, an animated failure/repair walkthrough, a static transcript, detailed reasoning, a solution sketch, adversarial checks, and an explicit proof boundary. The Claim Ledger capstone links the problems to a runnable local project.

## Development

Requires Node.js 22 or newer and Python 3.10+ with SQLite. No package dependencies or install step. Python packages the capstone and runs its acceptance tests.

```sh
npm run build
npm test
npm run dev
```

The local preview is http://127.0.0.1:4173. The build writes `dist/` and works beneath a GitHub Pages repository prefix. All fonts are local, and the standalone book downloads are self-contained.

## Content provenance

The authored Engineering Problem Map downloaded from the preceding book-authoring conversation embeds both complete HTML editions. Those editions were decoded without rewriting their content. `content/manifest.json` records their SHA-256 hashes. The original map and books remain preserved under `content/`; the build adds website navigation and responsive reader improvements only to the hosted reader copies.

- Volume I: 30 chapters and 193 print-layout sections.
- Volume II: 44 chapters and 382 print-layout sections.
- Both original EPUB files are included unchanged.
- The downloadable HTML books and offline problem map are unchanged originals.
- The **Embedded Labs** ZIPs recover the 63 and 55 individual downloadable files embedded in the books, with a provenance README. They are not the original complete companion archives and may omit setup files, verification reports, and additional material. Exercises and intentionally broken examples are preserved. Follow the relevant chapter for dependencies and execution.
- Original PDF editions and full companion ZIPs were not available locally. The older 125-page *Dependent Types for Systems Engineers* PDF was deliberately excluded because it is a different edition. Browser Print / Save as PDF is available from the full HTML editions.

Source claims about proof verification belong to the authored books. This website's checks validate site structure, links, script syntax, and downloads; they do not rerun Lean, Veil, TLC, or Verus proofs.

## Guided labs and capstone

`content/lessons/` holds 28 authored lesson records (84 hints and 168 illustrated frames). Each trace has a failing path and a repaired path. The browser player supports manual steps, play/pause, reset, reduced motion, and complete text transcripts; it stops when the reader changes problems or hides the page. The illustrations are narrated traces, not executable model-checker results. Solution snippets are explicitly labeled pseudocode.

`project.html` presents the six-milestone **Claim Ledger** project with architecture and phase diagrams, an optional browser-local progress checklist, an inspectable reference implementation, and a ZIP download. `projects/claim-ledger/` contains the starter, SQLite reference service, loopback HTTP adapter, 16 acceptance tests, a reproducible demo, and a bounded state explorer. Build packaging includes only seven reviewed source files with stable ZIP metadata, never local databases or bytecode.

The project tests cover competing admissions, partial-allocation prevention, tenant limits, idempotent retries, parameter conflicts, cancellation races, stale ticket operations, publication replay, injected rollback, an actual child-process crash before commit, persistence across reopen, and HTTP dispatch. The model is deliberately smaller than the service (one device, two clients, two grant generations); it exhausts 13 reachable fixed-model states and finds a four-action stale-release witness in the mutant. This is bounded evidence, not an unbounded proof or a machine-checked refinement of the Python service.

Run `npm run test:site` for site validation or `npm run test:project` for the project suite. The latter opens an ephemeral loopback port for its HTTP test. The original downloadable book/map editions remain unchanged and do not contain these new website-only guided expansions.

## Structure

- `content/`: original book HTML, original map, provenance manifest, and homepage template.
- `public/assets/`: shared design, interactive navigation, local fonts, reader enhancements, execution players, and capstone progress controls.
- `content/lessons/`: structured guided content and narrated traces.
- `projects/claim-ledger/`: runnable capstone source and acceptance suite.
- `scripts/render-lessons.mjs`: accessible guided-lab HTML generation.
- `scripts/package-project.py`: reproducible capstone ZIP packaging.
- `public/downloads/`: original EPUBs and recovered embedded lab bundles.
- `scripts/build.mjs`: deterministic static generation with source checksums.
- `scripts/verify.mjs`: local file and fragment checks across all HTML, chapter and problem coverage, script syntax, guided-lab coverage, animation data, capstone presence, and archive signatures.
- `.github/workflows/pages.yml`: builds, checks, and publishes the exact output to GitHub Pages on a push to `main`.

To add a missing original PDF or full lab archive later, place it in `public/downloads/`, add an explicit link to `content/home.html`, and update the availability note. Do not relabel recovered lab bundles as complete archives.

## Reader behavior

The authored HTML readers retain their search, dark theme, text sizing, chapter completion, code downloads, worked solutions, and interactive scenarios. The site adds library navigation, mobile contents keyboard handling, and a cross-page resume link. Progress is stored only in this browser's local storage; reading remains available if storage is blocked. Problem selections and filters are shareable in the URL. Without JavaScript, both books remain readable and the problem map shows every case.

## Publishing

Enable GitHub Pages with **GitHub Actions** as the build source. A successful `Publish book library` workflow deploys to the URL returned by its `github-pages` environment. There are no secrets in the repository and no third-party analytics, backend, or remote font service.
