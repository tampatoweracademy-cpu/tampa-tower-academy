# Where your image files go

All image files live in **`public/images/`**. Anything in `public/` is served
from the site root — e.g. `public/images/logo.png` becomes
`https://www.tampatower.org/images/logo.png`.

## Current images

| File | What it is | Used by |
|---|---|---|
| `logo.png` | The Tampa Tower Curriculum crest (transparent). | Header brand mark, Apple touch icon, schema.org logo. |
| `logo-dark.png` | The same crest with a cream outline for dark backgrounds (512px, transparent). | Home-page hero, footer, chat widget header. |
| `og-banner.jpg` | 1200×1200 social-share banner: the outlined crest on navy. | Open Graph + Twitter card previews. |
| `step-up-logo.png` | Step Up For Students provider mark. | Home page, Programs page. |
| `biblela.jpg` | BiblEla curriculum cover shot. | Curriculum page showcase. |
| `classroom-reading.jpg` | Students reading the ELA Bible worktext. | Curriculum page, "Our curriculum" section. |

The site favicon is `public/favicon.svg` — the only SVG still in use.

## Adding a new image

1. Drop the file in `public/images/`. Prefer JPEG for photos, PNG for logos and
   anything needing transparency.
2. Resize before committing. The content column maxes out at `--wrap` (68rem,
   about 1048px), so roughly 1600px on the long edge covers retina displays with
   headroom. There is no build-time image pipeline — whatever you commit is
   exactly what visitors download.
3. Reference it with a plain `<img>` carrying explicit `width`/`height` (which
   prevents layout shift) and descriptive `alt` text. Add `loading="lazy"` for
   anything below the fold. Match the existing tags, e.g.:

   ```astro
   <img
     src="/images/example.jpg"
     alt="Describe what is actually in the picture"
     class="example-shot"
     width="1600"
     height="1600"
     loading="lazy"
     decoding="async"
   />
   ```

   Place it inside a `<div class="wrap">`; an element dropped straight into a
   `<section>` will run edge to edge.

To display a square source as a wide banner without cropping a second file, let
CSS do it — see `.classroom-shot` in `src/pages/curriculum.astro`, which uses
`aspect-ratio` with `object-fit: cover` and an `object-position` that keeps the
subject in frame.

## Keeping files small

Images are optimized with [sharp](https://sharp.pixelplumbing.com/) through
one-off scripts in `scripts/` — see `process-images.mjs` and
`process-curriculum-crest.mjs`, which builds all three crest files from
`incoming/curriculum-crest.webp`. (`process-logo.mjs` and
`process-logo-dark.mjs` made the earlier Academy crest and are kept for
reference; running them would bring the old crest back.) The pattern is: drop the original in `incoming/`
(gitignored, so originals stay out of the repo), run the script, and commit the
optimized result in `public/images/`. This is not part of `npm run build`; it is
run by hand when an image changes.

`sharp` is imported by those scripts but is not listed in `package.json`, so
install it before running one.

Settings that matter:

- **Photos and anything fully opaque → JPEG.** `.jpeg({ quality: 84, mozjpeg: true })`
  is what `process-images.mjs` uses. A PNG of an opaque image pays for an alpha
  channel it never uses: `og-banner` was a 1192 KB PNG with zero transparent
  pixels and became a 164 KB JPEG at the same 1200x1200, with no visible
  difference.
- **Logos and anything transparent → PNG, with `palette: true`.**
  `.png({ compressionLevel: 9, palette: true })` quantizes to a palette while
  keeping alpha, and for flat logo art the saving is large: the outlined
  `logo-dark.png` is 432 KB without it and 118 KB with it.

Before assuming a PNG needs to stay a PNG, check whether it actually uses
transparency; "saved as a 32-bit PNG" and "has transparent pixels" are not the
same thing.

## Images we intentionally left out

- **The books-vs-Bible graphic**: its book covers have garbled, misspelled text
  ("Wonderfful Wizerare of Oz", "Machefff"). That message is clean text on the
  home page instead. If a corrected version turns up, it can go back in.
- **The Facebook post screenshots**: their wording is now real text on the site;
  the screenshots themselves (with Facebook's like/comment bar) aren't used.
