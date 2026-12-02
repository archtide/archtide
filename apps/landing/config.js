// Site-wide settings. Edit this file only; index.html and main.js read from it.
window.LANDING_CONFIG = {
  // Provisional product name. Every element marked with [data-name] and the
  // page <title> are filled from here, so renaming is a one-line change.
  // (index.html also keeps the same text as a no-JS fallback.)
  PRODUCT_NAME: "Archtide",

  // Slug used in the example `uses:` line of the install snippet.
  ACTION_SLUG: "archtide/archtide@v0",

  // Where the waitlist form posts.
  // To connect it:
  //   1. Create a form at https://formspree.io (or Tally/Buttondown with a POST endpoint).
  //   2. Replace YOUR_FORM_ID below with the ID Formspree gives you,
  //      e.g. "https://formspree.io/f/xayzabcd".
  // The form submits with fetch() and `Accept: application/json`, so the page
  // never reloads; without JavaScript it falls back to a normal POST.
  WAITLIST_ENDPOINT: "https://formspree.io/f/YOUR_FORM_ID",
};
