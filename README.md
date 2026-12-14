# Building Verified Software

A static library for **Dependent Types for Engineers** and **Formal Verification for Engineers**, with a searchable chapter index and 28 cross-book engineering problems.

## Development

Requires Node.js 22 or newer. No package dependencies or install step.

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

## Structure

- `content/`: original book HTML, original map, provenance manifest, and homepage template.
- `public/assets/`: shared design, interactive navigation, local fonts, and reader enhancements.
- `public/downloads/`: original EPUBs and recovered embedded lab bundles.
- `scripts/build.mjs`: deterministic static generation with source checksums.
- `scripts/verify.mjs`: local file and fragment checks across all HTML, chapter and problem coverage, script syntax, and archive signatures.
- `.github/workflows/pages.yml`: builds, checks, and publishes the exact output to GitHub Pages on a push to `main`.

To add a missing original PDF or full lab archive later, place it in `public/downloads/`, add an explicit link to `content/home.html`, and update the availability note. Do not relabel recovered lab bundles as complete archives.

## Reader behavior

The authored HTML readers retain their search, dark theme, text sizing, chapter completion, code downloads, worked solutions, and interactive scenarios. The site adds library navigation, mobile contents keyboard handling, and a cross-page resume link. Progress is stored only in this browser's local storage; reading remains available if storage is blocked. Problem selections and filters are shareable in the URL. Without JavaScript, both books remain readable and the problem map shows every case.

## Publishing

Enable GitHub Pages with **GitHub Actions** as the build source. A successful `Publish book library` workflow deploys to the URL returned by its `github-pages` environment. There are no secrets in the repository and no third-party analytics, backend, or remote font service.
