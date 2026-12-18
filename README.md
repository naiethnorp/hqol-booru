# HQoL Booru

Your QoL Booru Tools.

A userscript (Tampermonkey) for image boards: it replaces the post grid of supported sites with one gallery view that looks and works the same everywhere, with tags, rating, score, resolution and video length on every card, highlight and hide by tag, and a lightbox to browse posts without leaving the list.

Work in progress. Supported so far: Danbooru.

## Gallery view
- Cards with resolution class (LD … 4K), file type or video length (♪ when it has sound), rating and score, plus copyright, character and artist lines under each post
- Hover tooltip with every tag, grouped by type, and the post's details; on touch screens an ⓘ button opens it as a bottom sheet
- Highlight tags and hide tags (blur or remove), All / Only modes, an Authors panel for artists
- Load more pages into the same view, optional infinite scroll; sort by score, size, newest or video length
- Keyboard shortcuts and settings, as in HQoL

## Development
```bash
npm install
npm run dev     # rebuild dist/ on every change
npm test        # adapters, media helpers, captions, queue, stores (Node test runner)
npm run build   # one-off build
npm run release # build and copy the userscript to release/
```

Dev loader: install `dist/hqolb.dev.user.js` in Tampermonkey (open `file:///…/dist/hqolb.dev.user.js`). It `@require`s `dist/hqolb.user.js` from disk, so a page reload picks up every rebuild. Tampermonkey needs **Allow access to file URLs**. For Firefox-based browsers, serve `dist/` on `http://localhost:8124` and install `dist/hqolb.dev.http.user.js` instead.

Adding a site: see [docs/adding-a-site.md](docs/adding-a-site.md).

## License
GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See [LICENSE](LICENSE).
