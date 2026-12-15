# Heliojax: instructions for coding agents

Heliojax is a server-rendered Grav theme for presenting a fictional world: a rotating WebGL globe orbiting a sun, with landmark cards that are Grav sub-pages. Its structure follows [Wingspread](https://github.com/Rionquosue/grav-theme-wingspread) (theme layout, settings, `_demo/pages`, After Dark support). Its base templates are a trimmed copy of [grava-the-hud](https://github.com/handtrixx/grav-theme-grava-the-hud) (MIT, Trilby Media; see `LICENSE`), and its wiki templates, `js/wiki.js` and `css/wiki.css` are ported from the same theme's wiki and look, rebuilt on the Heliojax settings instead of Blades CSS.

## Requirements

* Grav 2.2.45 or later, PHP 8.3+, with Admin2 (the `media` and `colorpicker` fields).
* Optional: the [After Dark](https://github.com/Rionquosue/grav-plugin-afterdark) plugin.
* Bundled: three.js 0.187.0 (`js/vendor/three`, MIT) and three fonts (`fonts/README.md`). Nothing loads from a CDN.

The folder must be named `heliojax`: Grav loads `Grav\Theme\Heliojax` from `heliojax.php`.

## Layout

```
heliojax.php              Theme class: Twig functions, palette and font CSS, globe JSON, media resolution
heliojax.yaml             Default theme settings
blueprints.yaml           Theme settings form (Fonts, Colours)
blueprints/
  home.yaml               Home page: Globe tab
  orbital_body.yaml       Orbital Body page: Globe tab
  card.yaml               Card page: Card tab
  wiki.yaml               Wiki page: Wiki tab
  wiki_article.yaml       Wiki Article page: Wiki tab
  partials/globe.yaml     Globe fields shared by home and orbital_body
  partials/wiki.yaml      Wiki fields shared by wiki and wiki_article
templates/
  home.html.twig          Globe scene, focused on the primary world
  orbital_body.html.twig  The same scene, focused on this body
  card.html.twig          A card's expanded frame as its own page
  wiki.html.twig          A wiki page: lists its sub-pages, or reads as an article when it has none
  wiki_article.html.twig  A wiki page always shown as an article
  default.html.twig, error.html.twig
  partials/               base, logo, navigation, globe, dossier, content-header, wiki-*
css/heliojax.css          Shell, globe and card styles; colours and fonts only through --hj-* variables
css/wiki.css              Content and wiki pages (default, error, wiki, wiki_article), loaded after heliojax.css
js/globe.js               three.js scene, cards, leader lines, drag spin (ES module)
js/dossier.js             Expanded card frame and carousel, shared by globe.js and card pages
js/menu.js                Menu button
js/wiki.js                Wiki tree branches, table of contents, drawer on narrow screens
js/vendor/three/          three.js build and the addons it needs; update as one set
fonts/                    Default fonts
content/Placeholder/      Generated placeholder art used by _demo/pages
_demo/pages/              Sample site; copy to user/pages
```

## Page hierarchy

Pick a template by the page's markdown file name (`home.md`, `orbital_body.md`, `card.md`) or its `template:` header.

```
Home (home.md)                      the primary world
├── Card (card.md)                  a landmark on the primary world or one of its satellites
└── Orbital Body (orbital_body.md)  another world in the same system
    └── Card (card.md)              a landmark on that body or one of its satellites
```

* Only published pages count. A page with `afterdark: true` is left out until a visitor switches After Dark on.
* The scene draws every body in the system on every globe page; `globeJson()` walks up to the Home page to collect them. Only the focused body shows cards.
* Tapping or clicking the focused planet (a press that moves under 6px, released within 350ms) hides or shows its cards; the choice is kept per body until the page is left. Dragging spins it.
* A card's `target` is empty (its parent body) or a satellite id: the satellite's name in lower case with non-alphanumerics as `-`. The **Appears On** list comes from `Heliojax::cardTargetOptions()`.

The wiki is a separate branch, usually a top-level page:

```
Wiki (wiki.md)                      the top of the wiki: sidebar tree and breadcrumbs start here
├── Wiki (wiki.md)                  a section: lists its pages
│   └── Wiki (wiki.md)              an article: no sub-pages
└── Wiki Article (wiki_article.md)  always an article
```

* `hj_wiki_root()` finds the top: the highest page in an unbroken chain of Wiki and Wiki Article parents.
* The sidebar lists every published page under the top in folder order; listings sort sections by folder and entries by title; prev/next steps through article siblings by title.
* Wiki frontmatter: `subtitle` (lead line under the title), `description` (listing excerpt; empty uses the summary), `wikitags` (chips), `show_breadcrumbs` (default true). A first `# Heading` in the content is dropped, since the header band shows the title.

Globe frontmatter (Home and Orbital Body):

``` yaml
globe:
  texture: theme://content/Placeholder/topography.png   # Web Mercator, ±85.0511°, lon -180 at left
  au: 1                                                 # distance from the sun
  satellites:
    - name: Octra
      model: theme://content/Placeholder/satellites/octra.glb   # .glb/.gltf; empty uses a sphere
      texture: ''
```

Card frontmatter; the page content is the summary:

``` yaml
code: LM-01
subtitle: Volcanic        # the "Type" line
lat: 18.4                 # degrees, north positive
lon: -38                  # degrees, east positive
target: ''                # '' = parent body, or a satellite id
preview: image on the card
carousel: [images or videos in the expanded frame]
```

## Media values

Every media field takes a page-local file name, a `media://` path (Media library), a `theme://` path or a URL; `Heliojax::mediaItem()` resolves them. Captions come from the medium's `description` (page media) or a `<file>.meta.yaml` sidecar beside a stream file, then `alt`.

## Theme settings

* Fonts: `fonts.logo`, `fonts.header`, `fonts.body`, each a list of font files from the Media library. Weight and style come from the file name, as in Wingspread. Empty uses the bundled font.
* Colours: `palette.primary`, `.active`, `.inactive`, `.logo`, `.header`, `.body`. Defaults are defined once, in `Heliojax::PALETTE`; `heliojax.yaml` and `blueprints.yaml` repeat them and must match.
* `heliojax.php` writes both as `--hj-*` custom properties. CSS and `globe.js` read only those variables; never hard-code a themeable colour or font.
* In `css/wiki.css`: Primary is the accent (grid, rules, links, heading bars); Activated Element is the current tree node, TOC entry and hover states; Inactive Element is dividers, outlines and chips; Logo / Decorative Text and font are the header band title; Header Text and font are headings and chrome (tree, breadcrumbs, dates, chips); Body Text and font are the copy. Muted text is mixed from Body Text and the background.

## After Dark

* The toggle is the plugin's `partials/afterdark-toggle.html.twig`, included when the plugin is enabled. It sits in the menu panel on every page except Wiki and Wiki Article pages, where it is on the top bar. A template picks the place by overriding `{% block afterdark_place %}` with `menu` or `bar`.
* Regions that change with it carry `data-afterdark-region`: `menu`, `globe-data`, `card`, `content`.
* Scripts re-initialise on the `afterdark:change` event (`globe.js` rebuilds the system; `dossier.js` re-binds static frames; `wiki.js` re-binds the tree and table of contents).

## Conventions

* Look up the latest stable version of Grav, three.js and any other dependency at its primary source before adding or updating it. Use non-deprecated APIs; the page must log no deprecation warnings (e.g. use `THREE.Timer`, not `THREE.Clock`).
* Keep the theme slot-in: no plugin is required, and every world-specific value lives in page frontmatter or theme settings, not in code.
* Placeholder art stays in `content/Placeholder/`; demo pages refer to it with `theme://content/Placeholder/...`.
* Do not commit AI tool directories (`.gitignore`).
* Commit messages end with only `Written with machine coding tools.`.

## Testing

No test suite ships. To check a change:

1. Unzip `grav-admin-v<version>.zip` from the Grav release, link this repo to `user/themes/heliojax`, copy `_demo/pages` to `user/pages`, set `pages.theme: heliojax`, and add the After Dark plugin.
2. Create a user (`bin/plugin login new-user`), then serve with `php -S 127.0.0.1:8000 system/router.php`.
3. In a browser (Playwright is enough): the home page shows up to 8 cards, nearest the cursor first; dragging spins the globe; a card opens its frame with the carousel; `/home/cinder` focuses Cinder; a card URL renders its frame as a page; `/wiki` lists the sample wiki and its articles show the tree, breadcrumbs, table of contents and prev/next; switching After Dark on shows `afterdark: true` cards and wiki pages. The console must stay free of errors and warnings.
