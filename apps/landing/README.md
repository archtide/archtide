# Landing page

Static one-page landing with a waitlist form. Plain HTML, CSS and JS: no build step, no dependencies. Open `index.html` directly in a browser to preview it.

```
apps/landing/
├─ index.html     page markup, including the inline SVG dependency graph
├─ styles.css     all styles and the demo animation
├─ config.js      product name, Action slug and waitlist endpoint (edit this one)
├─ main.js        name injection, demo pause/play, copy button, waitlist switch
├─ og.png         1200x630 social preview
├─ robots.txt
└─ screenshots/   Playwright captures at 375 px and 1280 px
```

## Rename the product

The name is provisional. Change `PRODUCT_NAME` in `config.js` and every element marked `data-name`, the bot name in the PR mock, the check name and the page title update. `ACTION_SLUG` controls the `uses:` line of the install snippet. `index.html` keeps "Archtide" as no-JS fallback text, so search and replace it there too before launch (also update the `<title>` and meta description, which crawlers read without JS).

## Connect the waitlist form

1. Create a free form at [formspree.io](https://formspree.io). Formspree emails you each signup and lets you export them as CSV.
2. Copy the form endpoint, e.g. `https://formspree.io/f/xayzabcd`.
3. In `config.js`, replace `https://formspree.io/f/YOUR_FORM_ID` in `WAITLIST_ENDPOINT` with it.
4. Deploy, then submit a test email from the live page and confirm it appears in Formspree. (Formspree may ask you to confirm the first submission by email.)

The page switches automatically, with no other edit. `main.js` treats an empty `WAITLIST_ENDPOINT`, or one that still contains `YOUR_FORM_ID`, as "not configured":

- **Not configured (today):** the email form is hidden. The "Early access" block shows three real actions instead: star the repo, Watch → Releases (with the one-line steps), and join GitHub Discussions. The install snippet sits below it.
- **Configured:** the "Early access" block is hidden and the form (email plus optional role, inline success and error messages) is shown.

The form posts with `fetch()` and `Accept: application/json`, so messages show inline without a reload. Fields sent: `email` (required) and `role` (optional). Any provider that accepts a form POST and returns a 2xx works (Tally, Buttondown, Getform); only the URL changes.

## Social preview image

`og.png` (1200×630) is a Playwright capture of the PR mock, used by the Open Graph and Twitter card tags. Regenerate it if the mock changes. The `og:image` and canonical URLs in `index.html` are absolute (`https://archtide.github.io/archtide/`); update them if you add a custom domain.

## Deploy to GitHub Pages

1. Push the repo to GitHub.
2. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Add `.github/workflows/landing.yml`:

```yaml
name: Deploy landing
on:
  push:
    branches: [main]
    paths: ["apps/landing/**"]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/upload-pages-artifact@v3
        with:
          path: apps/landing
      - id: deploy
        uses: actions/deploy-pages@v4
```

The site is served at `https://<user>.github.io/<repo>/`. All asset paths are relative, so it works under a subpath. For a custom domain, add it under **Settings → Pages → Custom domain**.

## Deploy to Vercel

1. Import the repo at [vercel.com/new](https://vercel.com/new).
2. Set **Root Directory** to `apps/landing`.
3. Set **Framework Preset** to **Other**, leave the build command empty and the output directory as `.`.
4. Deploy. Every push to `main` redeploys.

From the CLI instead: `cd apps/landing && npx vercel` (and `npx vercel --prod` for production).

## Record the demo GIF

The PR mock (`#demo-frame`) plays one 14 s loop: the `ui → db` edge draws in red, the rule is flagged, the check fails and merging is blocked, then it resets. To record it:

1. Open the page at 1280 px wide and scroll so the whole `#demo-frame` box is visible.
2. Record exactly 14 s of that box (e.g. ScreenToGif, Kap or LICEcap) and export as a looping GIF.

Append `?still` to the URL to render the final frame without animation, for static images. Visitors can pause the loop with the button above the demo, and with `prefers-reduced-motion` the demo shows only the final frame.

## Screenshots

Taken with Playwright (Chromium) at 375 px and 1280 px, full page, with `?still`:

- `screenshots/landing-375.png`, `screenshots/landing-1280.png`: full page
- `screenshots/demo-375-mid.png`, `screenshots/demo-1280-mid.png`: demo 4 s into the loop
- `screenshots/early-access-375.png`, `screenshots/early-access-1280.png`: the waitlist section as shipped (placeholder endpoint)
- `screenshots/form-375.png`, `screenshots/form-1280.png`: the same section with a fake endpoint, showing the form state

Neither width scrolls horizontally (`scrollWidth` equals the viewport width).
