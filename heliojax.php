<?php

declare(strict_types=1);

namespace Grav\Theme;

use Grav\Common\Data\Blueprint;
use Grav\Common\Grav;
use Grav\Common\Page\Interfaces\PageInterface;
use Grav\Common\Page\Media;
use Grav\Common\Page\Medium\Medium;
use Grav\Common\Theme;
use Grav\Common\Utils;
use Symfony\Component\Yaml\Yaml;
use Twig\TwigFilter;
use Twig\TwigFunction;

class Heliojax extends Theme
{
    /** Page templates that hold a globe: the system's root and the bodies under it. */
    private const array BODY_TEMPLATES = ['home', 'orbital_body'];

    /** Page templates of the wiki section. */
    private const array WIKI_TEMPLATES = ['wiki', 'wiki_article'];

    /** The shipped palette. Unset or invalid colours fall back to these. Keys match `palette.*` in blueprints.yaml. */
    public const array PALETTE = [
        'primary' => '#FFB02E',
        'active' => '#FFD84A',
        'inactive' => '#7A4410',
        'logo' => '#FFD84A',
        'header' => '#FFD84A',
        'body' => '#F3C98A',
    ];

    /** Font settings. Keys match `fonts.*` in blueprints.yaml; each sets the `--hj-font-<key>` CSS variable. */
    private const array FONT_ROLES = ['logo', 'header', 'body'];

    /** Font file formats by extension. */
    private const array FONT_FORMATS = ['woff2' => 'woff2', 'woff' => 'woff', 'ttf' => 'truetype', 'otf' => 'opentype'];

    /** Weights named in font file names, longest names first so "ExtraBold" is not read as "Bold". */
    private const array FONT_WEIGHTS = [
        'extralight' => 200, 'ultralight' => 200, 'extrabold' => 800, 'ultrabold' => 800,
        'semibold' => 600, 'demibold' => 600, 'hairline' => 100, 'regular' => 400, 'medium' => 500,
        'normal' => 400, 'black' => 900, 'heavy' => 900, 'light' => 300, 'thin' => 100, 'bold' => 700,
    ];

    /** Site Media library folders already loaded, by path under `media://`. */
    private array $mediaFolders = [];

    public static function getSubscribedEvents(): array
    {
        return [
            'onThemeInitialized' => ['onThemeInitialized', 0],
            'onTwigInitialized' => ['onTwigInitialized', 0],
        ];
    }

    public function onThemeInitialized(): void
    {
        Blueprint::addAllowedDynamicCallable(self::class . '::cardTargetOptions');
    }

    public function onTwigInitialized(): void
    {
        $twig = $this->grav['twig']->twig();
        $twig->addFunction(new TwigFunction('hj_media', $this->mediaItem(...)));
        $twig->addFunction(new TwigFunction('hj_globe_json', $this->globeJson(...)));
        $twig->addFunction(new TwigFunction('hj_card', $this->card(...)));
        $twig->addFunction(new TwigFunction('hj_fonts_css', $this->fontsCss(...)));
        $twig->addFunction(new TwigFunction('hj_colors_css', $this->colorsCss(...)));
        $twig->addFunction(new TwigFunction('hj_wiki_root', $this->wikiRoot(...)));
        $twig->addFilter(new TwigFilter('hj_without_first_heading', $this->withoutFirstHeading(...)));
    }

    // ---------------------------------------------------------------- wiki

    /**
     * The top of the wiki a page belongs to: the highest page in its unbroken chain of Wiki and Wiki Article
     * ancestors, or the page itself. The sidebar tree and the breadcrumbs start there.
     */
    public function wikiRoot(PageInterface $page): PageInterface
    {
        $root = $page;
        for ($parent = $page->parent(); $parent && in_array((string) $parent->template(), self::WIKI_TEMPLATES, true); $parent = $parent->parent()) {
            $root = $parent;
        }
        return $root;
    }

    /**
     * Rendered content without its first `<h1>`: the page title is shown in the header band above it, so a
     * title repeated as the first heading of the page's markdown is dropped.
     */
    public function withoutFirstHeading(string $content): string
    {
        return preg_replace('/<h1\b[^>]*>.*?<\/h1>/is', '', $content, 1) ?? $content;
    }

    // ---------------------------------------------------------------- globe data

    /**
     * The globe scene for a page, as JSON for templates/partials/globe.html.twig: every body of the system
     * the page belongs to (the Home page first, then its Orbital Body sub-pages), and which one the camera
     * follows (the page itself, or a card's parent). Pages hidden by After Dark are already unpublished
     * for the request, so they are left out.
     */
    public function globeJson(PageInterface $page): string
    {
        $focusPage = $page->template() === 'card' ? $page->parent() : $page;
        $root = $focusPage;
        while ($root !== null && $root->template() !== 'home') {
            $root = $root->parent();
        }
        $bodies = [];
        $focus = 0;
        if ($root !== null) {
            $bodyPages = [$root];
            foreach ($root->children()->published() as $child) {
                if ($child->template() === 'orbital_body') {
                    $bodyPages[] = $child;
                }
            }
            foreach ($bodyPages as $i => $bodyPage) {
                $bodies[] = $this->body($bodyPage, $i);
                if ($focusPage !== null && $bodyPage->path() === $focusPage->path()) {
                    $focus = $i;
                }
            }
        }

        return (string) json_encode(
            ['focus' => $focus, 'bodies' => $bodies],
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_INVALID_UTF8_SUBSTITUTE
        );
    }

    /** One body: its globe settings (the `globe` header) and its published Card sub-pages. */
    private function body(PageInterface $page, int $index): array
    {
        $globe = (array) (((array) $page->header())['globe'] ?? []);
        $au = $globe['au'] ?? null;
        $satellites = [];
        foreach ((array) ($globe['satellites'] ?? []) as $satellite) {
            $name = trim((string) (((array) $satellite)['name'] ?? ''));
            $satellites[] = [
                'id' => self::satelliteId($name),
                'name' => $name,
                'model' => $this->mediaItem((string) (((array) $satellite)['model'] ?? ''), $page)['url'] ?? null,
                'texture' => $this->mediaItem((string) (((array) $satellite)['texture'] ?? ''), $page)['url'] ?? null,
            ];
        }
        $cards = [];
        foreach ($page->children()->published() as $child) {
            if ($child->template() === 'card') {
                $cards[] = $this->card($child);
            }
        }

        return [
            'title' => (string) $page->title(),
            'url' => (string) $page->url(),
            'au' => is_numeric($au) && $au > 0 ? 0 + $au : 1 + $index * 0.5,
            'texture' => $this->mediaItem((string) ($globe['texture'] ?? ''), $page)['url'] ?? null,
            'satellites' => $satellites,
            'cards' => $cards,
        ];
    }

    /**
     * A Card page's data: position, target (empty for its body, else a satellite id), preview image,
     * carousel and content. Also used by templates/card.html.twig.
     */
    public function card(PageInterface $page): array
    {
        $header = (array) $page->header();
        $carousel = [];
        foreach ($this->mediaReferences($header['carousel'] ?? null) as $item) {
            $entry = $this->mediaItem($item, $page);
            if ($entry !== null && \in_array($entry['type'], ['image', 'video'], true)) {
                $carousel[] = [
                    'url' => $entry['url'],
                    'type' => $entry['type'],
                    'alt' => $entry['alt'],
                    'caption' => $entry['description'] !== '' ? $entry['description'] : $entry['alt'],
                ];
            }
        }
        $preview = $this->mediaItem((string) ($header['preview'] ?? ''), $page);

        return [
            'title' => (string) $page->title(),
            'url' => (string) $page->url(),
            'code' => (string) ($header['code'] ?? ''),
            'subtitle' => (string) ($header['subtitle'] ?? ''),
            'lat' => is_numeric($header['lat'] ?? null) ? 0 + $header['lat'] : 0,
            'lon' => is_numeric($header['lon'] ?? null) ? 0 + $header['lon'] : 0,
            'target' => (string) ($header['target'] ?? ''),
            'preview' => $preview !== null && $preview['type'] === 'image' ? $preview['url'] : null,
            'carousel' => $carousel,
            'html' => (string) $page->content(),
        ];
    }

    /** A satellite's id from its name: what a Card's `target` stores. */
    public static function satelliteId(string $name): string
    {
        return trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-');
    }

    /**
     * Options for the Card page's Appears On field: the parent body, then every satellite named on a Home
     * or Orbital Body page. A card on a satellite of another body than its parent shows on its parent body.
     *
     * @return array<string, string>
     */
    public static function cardTargetOptions(): array
    {
        $options = ['' => 'Orbital body (parent page)'];
        try {
            $pages = Grav::instance()['pages'];
            $pages->enablePages();
            foreach ($pages->all() as $page) {
                if (!\in_array($page->template(), self::BODY_TEMPLATES, true)) {
                    continue;
                }
                $globe = (array) (((array) $page->header())['globe'] ?? []);
                foreach ((array) ($globe['satellites'] ?? []) as $satellite) {
                    $name = trim((string) (((array) $satellite)['name'] ?? ''));
                    if ($name !== '') {
                        $options[self::satelliteId($name)] = 'Satellite: ' . $name . ' (' . $page->title() . ')';
                    }
                }
            }
        } catch (\Throwable) {
            // Pages unavailable (e.g. while the admin builds the form): only the body option.
        }

        return $options;
    }

    // ---------------------------------------------------------------- media

    /** A media picker value (a string, comma list or list) as a list of non-empty items. */
    private function mediaReferences(mixed $value): array
    {
        $items = \is_string($value) ? explode(',', $value) : (array) $value;

        return array_values(array_filter(array_map(
            static fn ($item): string => \is_string($item) ? trim($item) : '',
            $items
        ), static fn (string $item): bool => $item !== ''));
    }

    /**
     * One media picker value: a URL, a `media://` file from the site Media library, a file under another
     * Grav stream (`theme://`, `user://`, ...; the placeholders in content/Placeholder are `theme://`), or,
     * with a page, a file in that page's folder. Null when it can't be found.
     *
     * @return array{url: string, type: string, alt: string, description: string}|null
     */
    public function mediaItem(string $item, ?PageInterface $page = null): ?array
    {
        $item = trim($item);
        if ($item === '') {
            return null;
        }
        if (preg_match('#^(https?:)?//#i', $item)) {
            return $this->fileEntry($item, $item, null);
        }
        if (str_starts_with($item, 'media://')) {
            $path = substr($item, 8);
            $dir = str_contains($path, '/') ? substr($path, 0, strrpos($path, '/')) : '';
            if (!\array_key_exists($dir, $this->mediaFolders)) {
                $found = $this->grav['locator']->findResource('media://' . $dir, true);
                $this->mediaFolders[$dir] = \is_string($found) && is_dir($found) ? new Media($found) : null;
            }
            $medium = $this->mediaFolders[$dir]?->get(basename($path));

            return $medium instanceof Medium ? $this->mediumEntry($medium) : null;
        }
        if (preg_match('#^[a-z][a-z0-9+.-]*://#i', $item)) {
            $relative = $this->grav['locator']->findResource($item, false);
            if (!\is_string($relative) || !is_file(GRAV_ROOT . '/' . $relative)) {
                return null;
            }
            $url = rtrim((string) Utils::url('/'), '/') . '/' . implode('/', array_map('rawurlencode', explode('/', $relative)));

            return $this->fileEntry($item, $url, GRAV_ROOT . '/' . $relative);
        }
        $medium = $page?->media()->get($item);

        return $medium instanceof Medium ? $this->mediumEntry($medium) : null;
    }

    /** @return array{url: string, type: string, alt: string, description: string} */
    private function mediumEntry(Medium $medium): array
    {
        return [
            'url' => (string) $medium->url(),
            'type' => (string) $medium->get('type'),
            'alt' => (string) ($medium->get('alt') ?? ''),
            'description' => (string) ($medium->get('description') ?? ''),
        ];
    }

    /**
     * A URL or a stream file. Its type comes from the extension; a stream file's `alt` and `description`
     * come from a `<file>.meta.yaml` beside it, as Grav reads them for page media.
     *
     * @return array{url: string, type: string, alt: string, description: string}
     */
    private function fileEntry(string $item, string $url, ?string $file): array
    {
        $extension = strtolower(pathinfo((string) parse_url($item, PHP_URL_PATH), PATHINFO_EXTENSION));
        $type = match (true) {
            \in_array($extension, ['mp4', 'webm', 'ogv', 'mov', 'm4v'], true) => 'video',
            \in_array($extension, ['glb', 'gltf'], true) => 'model',
            \in_array($extension, ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'svg'], true) => 'image',
            default => 'file',
        };
        $meta = [];
        if ($file !== null && is_file($file . '.meta.yaml')) {
            $meta = (array) Yaml::parse((string) file_get_contents($file . '.meta.yaml'));
        }

        return [
            'url' => $url,
            'type' => $type,
            'alt' => (string) ($meta['alt'] ?? ''),
            'description' => (string) ($meta['description'] ?? ''),
        ];
    }

    // ---------------------------------------------------------------- colours and fonts

    /** A colour as written for CSS, or null if it isn't one this theme writes (hex, functions, names). */
    private static function cssColor(mixed $value): ?string
    {
        $value = trim(is_scalar($value) ? (string) $value : '');

        return $value !== '' && preg_match('/^[#a-zA-Z0-9(),.%\s\/-]+$/', $value) ? $value : null;
    }

    /** The Colours settings as `--hj-<key>` CSS variables; unset or invalid colours use PALETTE. */
    public function colorsCss(): string
    {
        $saved = (array) $this->grav['config']->get('themes.heliojax.palette', []);
        $declarations = [];
        foreach (self::PALETTE as $key => $default) {
            $declarations[] = "--hj-{$key}: " . (self::cssColor($saved[$key] ?? null) ?? $default) . ';';
        }

        return ':root { ' . implode(' ', $declarations) . ' }';
    }

    /**
     * The Fonts settings: an @font-face for each picked file and a `--hj-font-<role>` variable naming it.
     * A role with no file keeps the theme's font (css/heliojax.css).
     */
    public function fontsCss(): string
    {
        $config = (array) $this->grav['config']->get('themes.heliojax.fonts', []);
        $faces = [];
        $vars = [];
        foreach (self::FONT_ROLES as $role) {
            $sources = [];
            foreach ($this->mediaReferences($config[$role] ?? null) as $file) {
                $face = $this->fontFace("hj-font-{$role}", $file);
                if ($face !== null) {
                    $sources[] = $face;
                }
            }
            if ($sources !== []) {
                $faces[] = implode("\n", $sources);
                $generic = $role === 'body' ? 'monospace' : 'sans-serif';
                $vars[] = "--hj-font-{$role}: \"hj-font-{$role}\", {$generic};";
            }
        }

        return trim(implode("\n", $faces) . ($vars !== [] ? "\n:root { " . implode(' ', $vars) . ' }' : ''));
    }

    /**
     * An @font-face for one `media://` font file. Its weight and style come from the file name
     * (such as `Inter-SemiBoldItalic.woff2`); a name with `Variable` or `[wght` covers weights 100 to 900.
     */
    private function fontFace(string $family, string $item): ?string
    {
        $extension = strtolower(pathinfo($item, PATHINFO_EXTENSION));
        if (!str_starts_with($item, 'media://') || !isset(self::FONT_FORMATS[$extension])) {
            return null;
        }
        $path = $this->grav['locator']->findResource($item, false);
        if (!\is_string($path) || !is_file(GRAV_ROOT . '/' . $path)) {
            return null;
        }
        $url = rtrim((string) Utils::url('/'), '/') . '/' . implode('/', array_map('rawurlencode', explode('/', $path)));
        $name = strtolower(pathinfo($item, PATHINFO_FILENAME));
        $weight = '400';
        if (preg_match('/variable|\\[wght/', $name)) {
            $weight = '100 900';
        } else {
            foreach (self::FONT_WEIGHTS as $word => $value) {
                if (str_contains($name, $word)) {
                    $weight = (string) $value;
                    break;
                }
            }
        }
        $style = preg_match('/italic|oblique/', $name) ? 'italic' : 'normal';
        $format = self::FONT_FORMATS[$extension];

        return "@font-face { font-family: \"{$family}\"; src: url(\"{$url}\") format(\"{$format}\"); font-weight: {$weight}; font-style: {$style}; font-display: swap; }";
    }
}
