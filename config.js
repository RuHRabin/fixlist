// ─────────────────────────────────────────────────────────────
//  Fixlist settings. This is the only file you need to edit.
//  Everything else works as-is. See "Run your own copy" in README.md for where each key comes from (all free).
// ─────────────────────────────────────────────────────────────
window.FIXLIST = {
  // where the site lives once deployed (used for share links, sitemap and SEO)
  siteUrl: 'https://check.ruhrbin.site',

  // you: shown on the "Get it fixed" section and in the cold emails the tool writes
  owner: {
    name: 'Rakib Ul Hasan Rabin',
    firstName: 'Rabin',
    email: 'contact@ruhrbin.site',
    portfolio: 'https://ruhrbin.site',
  },

  // Google PageSpeed Insights API key (free, 25,000 checks a day).
  // Leave empty to use Google's shared quota, which often runs out. How to get and restrict one: README.md.
  psiKey: 'AIzaSyC0iazoCiaMQc-BhkvKRJoB9Aj9e6qHeFc',

  // Web3Forms access key (free, 250 messages a month) so the hire form emails you.
  // Leave empty and the form opens the visitor's email app instead. See README.md.
  web3formsKey: '',

  // what you sell. shown on the site and used in the cold emails. change freely.
  packages: [
    { name: 'Speed & mobile fix', price: '$90', days: '3', points: ['Compress and resize images', 'Remove what slows the first load', 'Fix layout on phones', 'Before / after report'] },
    { name: 'Google basics', price: '$60', days: '2', points: ['Titles and descriptions for every page', 'Sitemap and Search Console setup', 'Fix broken links and missing alt text', 'Business details Google can read'] },
    { name: 'New fast website', price: 'from $250', days: '7', points: ['Up to 5 pages, built to score 90+', 'Works great on phones', 'Contact or booking form', 'Free hosting setup'] },
  ],
  // the package the cold-email writer offers by default (index in the list above)
  emailPackage: 0,

  // optional extras. leave empty until you have them.
  adsenseClient: '', // e.g. 'ca-pub-1234567890123456' after AdSense approves the site
  tipUrl: '',        // e.g. a Buy Me a Coffee link, shown as a small "Support this tool" link
};
