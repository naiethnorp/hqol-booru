# HQoL Booru

Your QoL Booru Tools.

A userscript (Tampermonkey) for image boards: it replaces the post grid of the supported sites with one gallery view that looks and works the same everywhere, with tags, rating, score, resolution and video length on every card, highlight and hide by tag, and a lightbox to browse posts without leaving the list.

## Gallery view
- Cards with resolution class (LD … 4K), file type or video length (♪ when it has sound), rating and score, plus copyright, character and artist lines under each post
- Caption rules per site: rename, leave out or group copyright, character and artist names
- Hover tooltip with every tag, grouped by type, and the post's details; on touch screens an ⓘ button opens it as a bottom sheet
- Highlight tags and hide tags (blur or remove), All / Only modes, rating and type filters, an artist panel
- Highlight and hide entries can stand for several tags and be cancelled by others
- Load more pages into the same view, optional infinite scroll; sort by score, size, newest or video length
- Seen counts on the cards

## Lightbox and post page
- A click on a card opens the post over the list: arrow keys or swipe through the posts, fit modes, tags at the side, next posts loaded ahead; Back closes it
- On the post page: fit to the window, scroll to the image, video volume / loop / autoplay, arrow keys through the list it was opened from

## Sites
Some sites answer their API only with a key (Settings → API key). Without one, HQoL Booru reads the list pages and each post's page instead. Adding a site: see [docs/adding-a-site.md](docs/adding-a-site.md).

## Development
```bash
npm install
npm run dev     # rebuild dist/ on every change
npm test        # adapters, media helpers, captions, queue, stores (Node test runner)
npm run build   # one-off build
npm run release # build and copy the userscript to release/
```

Dev loader: install `dist/hqolb.dev.user.js` in Tampermonkey (open `file:///…/dist/hqolb.dev.user.js`). It `@require`s `dist/hqolb.user.js` from disk, so a page reload picks up every rebuild. Tampermonkey needs **Allow access to file URLs**. For Firefox-based browsers, serve `dist/` on `http://localhost:8124` and install `dist/hqolb.dev.http.user.js` instead.


## License
GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See [LICENSE](LICENSE).
