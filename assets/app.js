/* Fixlist: free website checkup. Runs entirely in the browser: asks Google PageSpeed Insights to test a page,
   then turns the Lighthouse result into a graded, plain-English fix list. No server, no database. */
(() => {
'use strict';
const C = window.FIXLIST || {};
const OWNER = C.owner || {};
const PKGS = (C.packages && C.packages.length) ? C.packages : [{ name: 'Website fix', price: '$90', days: '3', points: [] }];
const API = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = { get(k, d) { try { const v = localStorage.getItem('fx:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('fx:' + k, JSON.stringify(v)); } catch {} } };
const MB = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const sec = (ms) => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
const stripMd = (s) => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '').replace(/\s*Learn (more|how)[^.]*\.?/gi, '').trim();
const firstSentence = (s) => { const t = stripMd(s); const m = t.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : t).trim(); };
const shareBase = () => (/^https?:$/.test(location.protocol) && !/claude|localhost|127\.0\.0\.1/.test(location.hostname)) ? location.origin + location.pathname : (C.siteUrl || '').replace(/\/?$/, '/');
const short = (u) => String(u).replace(/^https:\/\//, '').replace(/\/$/, '');
const shareLink = (m) => shareBase() + '?url=' + encodeURIComponent(short(m.url)).replace(/%2F/g, '/') + (m.strategy === 'desktop' ? '&s=desktop' : '');

/* ---------- address checking ---------- */
function normUrl(raw) {
  let s = String(raw || '').trim().replace(/^[<("']+|[>)"',]+$/g, '');
  if (!s) throw new Error('Type a website address first, like yourbusiness.com');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u; try { u = new URL(s); } catch { throw new Error('That doesn’t look like a website address. Try something like yourbusiness.com'); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) throw new Error('Fixlist can only check public websites, like yourbusiness.com');
  return u.href;
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/* ---------- talking to Google ---------- */
async function psi(url, strategy, signal) {
  const p = new URLSearchParams({ url, strategy, locale: 'en' });
  ['performance', 'seo', 'accessibility', 'best-practices'].forEach((c) => p.append('category', c));
  if (C.psiKey) p.set('key', C.psiKey);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 100000);
  if (signal) signal.addEventListener('abort', () => ctl.abort(), { once: true });
  let r, j;
  try { r = await fetch(API + '?' + p, { signal: ctl.signal }); j = await r.json().catch(() => ({})); }
  catch (e) { throw new Error(signal?.aborted ? 'Stopped.' : ctl.signal.aborted ? 'Google took too long to load that site. It may be very slow or blocking automated visits; try again in a minute.' : 'Couldn’t reach Google. Check your internet connection and try again.'); }
  finally { clearTimeout(t); }
  if (!r.ok) {
    const msg = j?.error?.message || '';
    if (r.status === 429) throw new Error(C.psiKey ? 'Too many checks in a short time. Wait a minute and try again.' : 'Google’s free shared limit is used up right now. Try again in a few minutes. (Site owner: add a free API key in config.js to fix this for good.)');
    if (/FAILED_DOCUMENT_REQUEST|ERRORED_DOCUMENT_REQUEST|DNS_FAILURE|NO_FCP|NOT_HTML/i.test(msg)) throw new Error('Google couldn’t open that page. Check the address is right and the site is online.' + (/NO_FCP/.test(msg) ? ' (The page never showed any content.)' : ''));
    if (/API key/i.test(msg)) throw new Error('The API key in config.js isn’t working. Check it, or leave it empty to use Google’s shared quota.');
    throw new Error('Google couldn’t test that page' + (msg ? ': ' + msg.replace(/^Lighthouse returned error:\s*/, '') : '.'));
  }
  if (j?.lighthouseResult?.runtimeError?.code && j.lighthouseResult.runtimeError.code !== 'NO_ERROR') throw new Error('Google couldn’t finish the test: ' + (j.lighthouseResult.runtimeError.message || j.lighthouseResult.runtimeError.code));
  return j;
}

/* ---------- plain English ---------- */
// group: audits that describe the same real-world problem are merged into one line
const PL = {
  images: { t: (x) => x.bytes > 51200 ? `Photos are ${MB(x.bytes)} larger than they need to be` : 'Photos aren’t optimised for phones', w: 'Oversized images are the most common reason small-business sites feel slow on a phone.', f: 'Resize photos to the size they’re shown at, save them as WebP, and lazy-load the ones further down the page.' },
  block: { t: (x) => x.items > 1 ? `The page waits on ${x.items} files before showing anything` : 'The page waits on files before showing anything', w: 'Visitors look at a blank screen while styles and scripts download one by one.', f: 'Load non-essential scripts later (defer or async) and keep only the CSS needed for the top of the page up front.' },
  js: { t: () => 'Too much JavaScript slows the page down', w: 'The phone has to download and run code the page doesn’t need, so it feels sluggish and taps respond late.', f: 'Remove unused plugins and widgets, and load chat, sliders and analytics after the page is visible.' },
  css: { t: () => 'Leftover styling code adds weight', w: 'Themes and page builders often ship styles for features you don’t use.', f: 'Remove unused CSS and minify what’s left. Many caching plugins can do this.' },
  gzip: { t: () => 'Files are sent uncompressed', w: 'Text files could be several times smaller on the way to the visitor.', f: 'Turn on Gzip or Brotli compression on the host or CDN. It’s usually a single setting.' },
  server: { t: (x) => x.display ? `The server takes ${x.display.replace(/^Root document took\s*/i, '')} to answer` : 'The server is slow to respond', w: 'Nothing can start loading until the server answers the first request.', f: 'Turn on page caching, move to better hosting, or put a free CDN like Cloudflare in front.' },
  redirect: { t: () => 'Visitors bounce through extra redirects', w: 'Each redirect adds another round trip before the page starts loading.', f: 'Link straight to the final address (for example https://www. version) everywhere.' },
  cache: { t: () => 'Returning visitors download everything again', w: 'Files that rarely change aren’t kept by the browser, so every visit is a first visit.', f: 'Set long cache lifetimes for images, fonts, CSS and JavaScript.' },
  weight: { t: (x) => x.num ? `The page is heavy: ${MB(x.num)} to download` : 'The page is heavy to download', w: 'On a mobile connection, every megabyte costs time and data.', f: 'Cut large images and videos, and drop scripts you don’t use.' },
  dom: { t: () => 'The page is built from too many pieces', w: 'Very large pages take longer to lay out and react to taps.', f: 'Simplify page-builder sections and long sliders, or split very long pages.' },
  third: { t: () => 'Outside widgets slow the page', w: 'Chat bubbles, trackers, embeds and ad scripts from other companies compete with your own content.', f: 'Remove the ones you don’t use and delay the rest until after the page has loaded.' },
  font: { t: () => 'Text stays invisible while fonts load', w: 'Visitors see empty space where your words should be.', f: 'Add font-display: swap to your fonts, or use the system font.' },
  lcpimg: { t: () => 'The main image loads too late', w: 'The biggest thing on screen is discovered or requested after less important files.', f: 'Don’t lazy-load the top image and give it fetchpriority="high".' },
  shift: { t: () => 'Things jump around while loading', w: 'Content moves as images, fonts and banners pop in, which causes mis-taps.', f: 'Give images and embeds a width and height, and reserve space for banners.' },
  gif: { t: () => 'Animated GIFs are huge', w: 'GIFs are often many times bigger than the same clip as video.', f: 'Convert GIFs to MP4 or WebM video.' },
  chain: { t: () => 'Important files are found late', w: 'Files that load other files create a chain the browser has to walk step by step.', f: 'Preconnect to the domains you rely on and shorten chains of files that load more files.' },
  http2: { t: () => 'The server uses an old connection protocol', w: 'Older HTTP/1.1 downloads files less efficiently.', f: 'Enable HTTP/2 or HTTP/3. Most CDNs do this for free.' },
  viewport: { t: () => 'The page isn’t set up for phones', w: 'Without a mobile viewport tag, phones show a tiny zoomed-out desktop page.', f: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.', imp: 3 },
  title: { t: () => 'The page has no title for Google', w: 'The title is the blue link people click in search results.', f: 'Give every page a unique title with your service and town, under about 60 characters.', imp: 3 },
  desc: { t: () => 'No description for Google results', w: 'Google shows a random snippet instead of your pitch, so fewer people click.', f: 'Write one or two sentences per page saying what you offer and where.', imp: 2 },
  status: { t: () => 'The page returns an error code', w: 'Google may drop pages that answer with an error.', f: 'Fix the server so the page answers with status 200.', imp: 3 },
  noindex: { t: () => 'Google is blocked from showing this page', w: 'A noindex tag or robots rule tells search engines to leave it out of results.', f: 'Remove the noindex tag or the robots.txt rule if this page should be found.', imp: 3 },
  robots: { t: () => 'The robots.txt file has errors', w: 'Search engines may misread which pages they’re allowed to visit.', f: 'Fix or simplify robots.txt.', imp: 2 },
  linktext: { t: () => 'Links say “click here” instead of where they go', w: 'Search engines and screen readers rely on link text to understand pages.', f: 'Use descriptive link text like “See our prices”.', imp: 1 },
  crawl: { t: () => 'Some links can’t be followed by Google', w: 'Links built with JavaScript instead of a real address are invisible to crawlers.', f: 'Use normal <a href> links for navigation.', imp: 2 },
  alt: { t: () => 'Images have no text description', w: 'Google and blind visitors can’t tell what the pictures show.', f: 'Add short alt text describing each important image.', imp: 2 },
  canon: { t: () => 'The page points Google to the wrong address', w: 'A broken canonical tag can make Google index a different page.', f: 'Make the canonical tag point to this page’s own final address.', imp: 2 },
  tiny: { t: () => 'Text is too small to read on phones', w: 'Visitors have to pinch and zoom to read.', f: 'Use at least 16px body text on mobile.', imp: 2 },
  tap: { t: () => 'Buttons and links are too small or too close to tap', w: 'People tap the wrong thing, especially on phones.', f: 'Make tap targets at least 44×44 px with space between them.', imp: 2 },
  contrast: { t: () => 'Some text is hard to read', w: 'Light grey text on white is hard to read outdoors and for older visitors.', f: 'Darken the text colour or lighten its background.', imp: 2 },
  btn: { t: () => 'Some buttons have no name for screen readers', w: 'Icon-only buttons are announced as just “button”.', f: 'Add visible text or an aria-label to every button.', imp: 2 },
  lname: { t: () => 'Some links have no readable name', w: 'Screen readers can’t tell visitors where these links go.', f: 'Give every link visible text or an aria-label.', imp: 2 },
  label: { t: () => 'Form fields have no labels', w: 'People using screen readers can’t tell what to type, and autofill works worse.', f: 'Add a visible label to every input.', imp: 2 },
  lang: { t: () => 'The page doesn’t say what language it’s in', w: 'Screen readers and translators may use the wrong language.', f: 'Add lang="en" (or your language) to the <html> tag.', imp: 1 },
  heading: { t: () => 'Headings skip levels', w: 'The page outline is confusing for screen readers and search engines.', f: 'Use headings in order: one H1, then H2s, then H3s.', imp: 1 },
  zoom: { t: () => 'Zooming is turned off', w: 'People who need bigger text can’t pinch to zoom.', f: 'Remove user-scalable=no and maximum-scale from the viewport tag.', imp: 2 },
  https: { t: () => 'The site isn’t fully secure (HTTPS)', w: 'Browsers show a “Not secure” warning, and Google ranks secure sites higher.', f: 'Turn on free HTTPS (Let’s Encrypt or Cloudflare) and redirect every http link.', imp: 3 },
  console: { t: () => 'The page shows errors behind the scenes', w: 'JavaScript errors can quietly break forms, menus or tracking.', f: 'Ask your developer to fix the errors listed in the technical details.', imp: 1 },
  stretch: { t: () => 'Some images are stretched or squashed', w: 'Distorted photos look unprofessional.', f: 'Keep each image’s original proportions.', imp: 1 },
  blurry: { t: () => 'Some images look blurry on sharp screens', w: 'Modern phones need slightly larger images to look crisp.', f: 'Serve images at about twice their display size, in WebP.', imp: 1 },
  old: { t: () => 'The site uses outdated browser features', w: 'Deprecated features can stop working in future browser updates.', f: 'Update the theme, plugins or code that use them.', imp: 1 },
  cookies: { t: () => 'Relies on third-party cookies', w: 'Browsers are restricting these, so some embeds or tracking may break.', f: 'Check which widgets set them and update or replace those widgets.', imp: 1 },
};
const MAP = {
  'uses-optimized-images': 'images', 'modern-image-formats': 'images', 'uses-responsive-images': 'images', 'offscreen-images': 'images', 'image-delivery-insight': 'images',
  'render-blocking-resources': 'block', 'render-blocking-insight': 'block',
  'unused-javascript': 'js', 'unminified-javascript': 'js', 'legacy-javascript': 'js', 'legacy-javascript-insight': 'js', 'duplicated-javascript': 'js', 'duplicated-javascript-insight': 'js', 'bootup-time': 'js', 'mainthread-work-breakdown': 'js', 'forced-reflow-insight': 'js', 'inp-breakdown-insight': 'js',
  'unused-css-rules': 'css', 'unminified-css': 'css', 'uses-text-compression': 'gzip', 'server-response-time': 'server', 'document-latency-insight': 'server', redirects: 'redirect',
  'uses-long-cache-ttl': 'cache', 'cache-insight': 'cache', 'total-byte-weight': 'weight', 'dom-size': 'dom', 'dom-size-insight': 'dom', 'third-party-summary': 'third', 'third-parties-insight': 'third',
  'font-display': 'font', 'font-display-insight': 'font', 'lcp-lazy-loaded': 'lcpimg', 'prioritize-lcp-image': 'lcpimg', 'lcp-discovery-insight': 'lcpimg',
  'unsized-images': 'shift', 'cls-culprits-insight': 'shift', 'layout-shifts': 'shift', 'efficient-animated-content': 'gif', 'uses-rel-preconnect': 'chain', 'network-dependency-tree-insight': 'chain', 'critical-request-chains': 'chain',
  'modern-http-insight': 'http2', 'uses-http2': 'http2', viewport: 'viewport', 'viewport-insight': 'viewport',
  'document-title': 'title', 'meta-description': 'desc', 'http-status-code': 'status', 'is-crawlable': 'noindex', 'robots-txt': 'robots', 'link-text': 'linktext', 'crawlable-anchors': 'crawl', 'image-alt': 'alt', canonical: 'canon', 'font-size': 'tiny', 'tap-targets': 'tap', 'target-size': 'tap',
  'color-contrast': 'contrast', 'button-name': 'btn', 'link-name': 'lname', label: 'label', 'html-has-lang': 'lang', 'heading-order': 'heading', 'meta-viewport': 'zoom',
  'is-on-https': 'https', 'errors-in-console': 'console', 'image-aspect-ratio': 'stretch', 'image-size-responsive': 'blurry', deprecations: 'old', 'third-party-cookies': 'cookies',
};
const GOOD = { https: 'Secure connection (HTTPS)', viewport: 'Set up for phones', title: 'Has a page title for Google', desc: 'Has a description for Google', noindex: 'Google is allowed to show it', status: 'Page loads without errors', alt: 'Images have text descriptions', contrast: 'Text is easy to read', gzip: 'Files are compressed', lang: 'Language is set', font: 'Text shows while fonts load', zoom: 'Visitors can zoom', label: 'Form fields are labelled', tap: 'Buttons are easy to tap', crawl: 'Links can be followed by Google' };
const CAT = { performance: 'Speed', seo: 'Google search', accessibility: 'Accessibility', 'best-practices': 'Safety & quality' };
const IMPN = { 3: 'High', 2: 'Medium', 1: 'Low' };

function analyse(data, strategy) {
  const lr = data.lighthouseResult || {}; const A = lr.audits || {}; const cats = lr.categories || {};
  const sc = (k) => (cats[k] && cats[k].score != null ? Math.round(cats[k].score * 100) : null);
  const scores = { perf: sc('performance'), seo: sc('seo'), a11y: sc('accessibility'), bp: sc('best-practices') };
  const W = { perf: .4, seo: .25, a11y: .2, bp: .15 }; let tot = 0, wt = 0;
  for (const k in W) if (scores[k] != null) { tot += scores[k] * W[k]; wt += W[k]; }
  const overall = wt ? Math.round(tot / wt) : 0;
  const grade = overall >= 90 ? 'A' : overall >= 80 ? 'B' : overall >= 65 ? 'C' : overall >= 50 ? 'D' : 'F';
  const num = (id) => A[id]?.numericValue;
  const lab = { lcp: num('largest-contentful-paint'), fcp: num('first-contentful-paint'), tbt: num('total-blocking-time'), cls: num('cumulative-layout-shift'), si: num('speed-index') };
  // real-visitor data (Chrome UX Report) when Google has it: the page itself first, then the whole site
  let fe = null, feScope = '';
  const pick = (x) => x && x.metrics && (x.metrics.LARGEST_CONTENTFUL_PAINT_MS || x.metrics.INTERACTION_TO_NEXT_PAINT);
  if (pick(data.loadingExperience) && !data.loadingExperience.origin_fallback) { fe = data.loadingExperience.metrics; feScope = 'this page'; }
  else if (pick(data.originLoadingExperience)) { fe = data.originLoadingExperience.metrics; feScope = 'the whole website'; }
  const field = fe ? {
    lcp: fe.LARGEST_CONTENTFUL_PAINT_MS && { v: fe.LARGEST_CONTENTFUL_PAINT_MS.percentile, cat: fe.LARGEST_CONTENTFUL_PAINT_MS.category, d: fe.LARGEST_CONTENTFUL_PAINT_MS.distributions },
    inp: fe.INTERACTION_TO_NEXT_PAINT && { v: fe.INTERACTION_TO_NEXT_PAINT.percentile, cat: fe.INTERACTION_TO_NEXT_PAINT.category, d: fe.INTERACTION_TO_NEXT_PAINT.distributions },
    cls: fe.CUMULATIVE_LAYOUT_SHIFT_SCORE && { v: fe.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100, cat: fe.CUMULATIVE_LAYOUT_SHIFT_SCORE.category, d: fe.CUMULATIVE_LAYOUT_SHIFT_SCORE.distributions },
    scope: feScope,
  } : null;
  const lcpMs = field?.lcp?.v || lab.lcp || 0;

  // issues: every failing, scored audit, merged into plain-English problems
  const groups = new Map(), seen = new Set(), passedKeys = new Set();
  for (const [ck, cat] of Object.entries(cats)) {
    for (const ref of cat.auditRefs || []) {
      if (ref.group === 'metrics' || ref.group === 'hidden' || seen.has(ref.id)) continue;
      const a = A[ref.id]; if (!a) continue; seen.add(ref.id);
      const mode = a.scoreDisplayMode;
      if (mode === 'notApplicable' || mode === 'manual' || mode === 'informative' || mode === 'error' || a.score == null) continue;
      const key = MAP[ref.id] || 'raw:' + ref.id;
      if (a.score >= 0.9) { if (MAP[ref.id]) passedKeys.add(MAP[ref.id]); continue; }
      const d = a.details || {}, ms = Math.max(d.overallSavingsMs || 0, a.metricSavings?.LCP || 0, a.metricSavings?.FCP || 0, (a.metricSavings?.TBT || 0) * .6);
      const bytes = d.overallSavingsBytes || 0;
      let imp = PL[MAP[ref.id]]?.imp || 0;
      if (ck === 'performance') imp = Math.max(imp, ms >= 1000 || bytes >= 1048576 ? 3 : ms >= 300 || bytes >= 150000 ? 2 : (a.metricSavings?.CLS || 0) >= .1 ? 2 : 1);
      else if (!imp) imp = (ref.weight || 0) >= 7 ? 2 : 1;
      if (a.score === 0 && imp < 2 && (ref.weight || 0) >= 7) imp = 2;
      const g = groups.get(key) || { key, cat: CAT[ck] || ck, imp: 0, ms: 0, bytes: 0, items: 0, display: '', tech: [] };
      g.imp = Math.max(g.imp, imp); g.ms = Math.max(g.ms, ms); g.bytes = Math.max(g.bytes, bytes); g.items = Math.max(g.items, (d.items || []).length);
      if (!g.display && a.displayValue) g.display = a.displayValue;
      if (a.numericValue && !g.num) g.num = a.numericValue;
      g.tech.push({ t: stripMd(a.title), v: a.displayValue || '', desc: firstSentence(a.description) });
      if (!PL[MAP[ref.id]]) { g.rawTitle = stripMd(a.title); g.rawWhy = firstSentence(a.description); }
      groups.set(key, g);
    }
  }
  // headline problems the audits sometimes miss
  const clsV = field?.cls?.v ?? lab.cls;
  if (clsV > .25 && !groups.has('shift')) groups.set('shift', { key: 'shift', cat: 'Speed', imp: 2, ms: 0, bytes: 0, items: 0, display: '', tech: [{ t: 'Cumulative Layout Shift', v: clsV.toFixed(2), desc: '' }] });
  const issues = [...groups.values()].map((g) => {
    const p = PL[g.key];
    return { key: g.key, cat: g.cat, imp: g.imp, impact: IMPN[g.imp], weight: g.imp * 1e7 + g.ms * 10 + g.bytes / 1000,
      title: p ? p.t(g) : g.rawTitle, why: p ? p.w : g.rawWhy, fix: p ? p.f : '', tech: g.tech };
  }).sort((a, b) => b.weight - a.weight);
  const passed = [...passedKeys].filter((k) => GOOD[k] && !groups.has(k)).map((k) => GOOD[k]);
  if (lcpMs && lcpMs <= 2500) passed.unshift('Main content shows within 2.5 s');
  if (clsV != null && clsV <= .1) passed.push('Nothing jumps around while loading');

  const shot = A['final-screenshot']?.details?.data || '';
  const film = (A['screenshot-thumbnails']?.details?.items || []).filter((x, i, arr) => i === 0 || x.data !== arr[i - 1].data);
  const url = lr.finalDisplayedUrl || lr.finalUrl || data.id || '';
  return { url, host: hostOf(url), strategy, when: lr.fetchTime || new Date().toISOString(), scores, overall, grade, lab, field, lcpMs, clsV, issues, passed, shot, film, weight: A['total-byte-weight']?.numericValue || 0 };
}

/* ---------- report ---------- */
const VERDICT = { A: 'Your site is in great shape.', B: 'Good, with a few quick wins.', C: 'Okay, but it’s costing you visitors.', D: 'Slow enough that many visitors will leave.', F: 'Many visitors will give up before it loads.' };
const tone = (v) => v == null ? '' : v >= 90 ? 'ok' : v >= 50 ? 'mid' : 'bad';
const RINGS = [['perf', 'Speed', 'How fast it loads'], ['seo', 'Google', 'Search basics'], ['a11y', 'Access', 'Easy for everyone'], ['bp', 'Safety', 'Security & quality']];
function ringSVG(v) {
  const C2 = 2 * Math.PI * 34, off = v == null ? C2 : C2 * (1 - v / 100);
  return `<svg viewBox="0 0 80 80" aria-hidden="true" class="c-${tone(v)}"><circle class="tr" cx="40" cy="40" r="34"/><circle class="vl" cx="40" cy="40" r="34" stroke-dasharray="${C2.toFixed(1)}" stroke-dashoffset="${reduce ? off.toFixed(1) : C2.toFixed(1)}" data-off="${off.toFixed(1)}"/><text x="40" y="41">${v == null ? '–' : v}</text></svg>`;
}
function vitalCard(lbl, f, labV, kind) {
  const val = f ? f.v : labV; if (val == null) return '';
  const good = kind === 'lcp' ? 2500 : kind === 'inp' ? 200 : .1, poor = kind === 'lcp' ? 4000 : kind === 'inp' ? 500 : .25;
  const t = val <= good ? 'ok' : val <= poor ? 'mid' : 'bad';
  const shown = kind === 'lcp' ? sec(val) : kind === 'inp' ? Math.round(val) + ' ms' : val.toFixed(2);
  const say = { lcp: ['Main content appears', 'Good is under 2.5 s'], inp: ['Reacts to a tap in', 'Good is under 200 ms'], cls: ['Layout shift', 'Good is 0.1 or less'] }[kind];
  const dist = f?.d?.length === 3 ? `<div class="dist" aria-label="${Math.round(f.d[0].proportion * 100)}% of visits good, ${Math.round(f.d[1].proportion * 100)}% need work, ${Math.round(f.d[2].proportion * 100)}% poor">${f.d.map((x) => `<i style="width:${(x.proportion * 100).toFixed(1)}%"></i>`).join('')}</div>` : '';
  return `<div class="vital"><p class="lbl">${say[0]}</p><b class="c-${t}">${shown}</b><p>${say[1]}${f ? '' : ' (test result)'}</p>${dist}</div>`;
}
let current = null;
function renderReport(m, opt = {}) {
  current = m;
  const R = $('#report'), price = PKGS[C.emailPackage || 0] || PKGS[0];
  const top = m.issues.slice(0, 8), more = m.issues.slice(8);
  const lcpLine = m.lcpMs ? `<strong>${sec(m.lcpMs)}</strong> before the main content shows on a ${m.strategy === 'desktop' ? 'computer' : 'phone'}${m.field?.lcp ? ' for most real visitors' : ''}.` : '';
  const issueHTML = (x, i) => `<article class="issue rv" style="--i:${i}"><span class="chip ${x.imp === 3 ? 'bad' : x.imp === 2 ? 'mid' : 'ok'}">${x.impact}</span><div><span class="cat">${esc(x.cat)}</span><h3>${esc(x.title)}</h3></div><div><p class="why">${esc(x.why)}</p>${x.fix ? `<p class="fix"><b>Fix:</b> ${esc(x.fix)}</p>` : ''}</div><details><summary>Technical details</summary><ul>${x.tech.map((t) => `<li>${esc(t.t)}${t.v ? ` – <b>${esc(t.v)}</b>` : ''}</li>`).join('')}</ul></details></article>`;
  R.innerHTML = `
  ${opt.sample ? '<p class="note" style="margin:0 0 12px"><b>Sample report</b> for a made-up dental clinic, so you can see what you’ll get. Check your own site above.</p>' : ''}
  <div class="rp-head rv">
    <div>
      <p class="rp-url">${m.strategy === 'desktop' ? 'Computer' : 'Phone'} test · ${opt.sample ? esc(m.host) : `<a href="${esc(m.url)}" target="_blank" rel="noopener nofollow">${esc(m.host)}</a>`} · ${new Date(m.when).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      <div class="verdict"><span class="grade" aria-label="Grade ${m.grade}">${m.grade}</span><div><h2 id="rep-h">${VERDICT[m.grade]}</h2><p>${lcpLine} Overall score ${m.overall} out of 100.</p></div></div>
      <div class="rings">${RINGS.map(([k, n, s]) => `<div class="ring">${ringSVG(m.scores[k])}<b>${n}</b><span>${s}</span></div>`).join('')}</div>
      <div class="rp-actions"><button class="btn y" type="button" data-act="fix">Get this fixed</button><button class="btn line" type="button" data-act="share">Copy share link</button><button class="btn line" type="button" data-act="email">Write a cold email</button><button class="btn line" type="button" data-act="print">Save as PDF</button></div>
      <p class="note" id="actstat" role="status"></p>
    </div>
    ${m.shot ? `<figure class="phone${m.strategy === 'desktop' ? ' desk' : ''}"><img src="${m.shot}" alt="How ${esc(m.host)} looks once loaded on a ${m.strategy === 'desktop' ? 'computer' : 'phone'}"><figcaption>What visitors see</figcaption></figure>` : ''}
  </div>
  ${m.film.length > 2 ? `<section class="rp-sec"><h2>What visitors see while they wait</h2><p class="sub">Snapshots from the test, from the moment someone taps your link.</p><div class="film">${m.film.map((f) => `<figure><img src="${f.data}" alt="Screen at ${sec(f.timing)}" loading="lazy"><figcaption>${sec(f.timing)}</figcaption></figure>`).join('')}</div></section>` : ''}
  <section class="rp-sec"><h2>${m.field ? 'Real visitors, last 28 days' : 'Speed in this test'}</h2><p class="sub">${m.field ? `From Chrome users who visited ${m.field.scope}. The bars show the share of good, okay and poor visits.` : 'Google doesn’t have enough real-visitor data for this site yet, so these numbers come from the test itself.'}</p>
    <div class="vitals">${vitalCard('lcp', m.field?.lcp, m.lab.lcp, 'lcp')}${m.field?.inp ? vitalCard('inp', m.field.inp, null, 'inp') : m.lab.tbt != null ? `<div class="vital"><p class="lbl">Busy while loading</p><b class="c-${m.lab.tbt <= 200 ? 'ok' : m.lab.tbt <= 600 ? 'mid' : 'bad'}">${Math.round(m.lab.tbt)} ms</b><p>Time the page can’t react to taps. Good is under 200 ms</p></div>` : ''}${vitalCard('cls', m.field?.cls, m.lab.cls, 'cls')}</div></section>
  <section class="rp-sec"><h2>${m.issues.length ? `What to fix, most important first` : 'Nothing important to fix'}</h2>${m.issues.length ? `<p class="sub">${m.issues.filter((x) => x.imp === 3).length} high, ${m.issues.filter((x) => x.imp === 2).length} medium and ${m.issues.filter((x) => x.imp === 1).length} low priority.</p>` : ''}
    <div class="issues">${top.map(issueHTML).join('')}</div>
    ${more.length ? `<details class="rp-more" style="margin-top:12px"><summary class="btn line sm">Show ${more.length} smaller issues</summary><div class="issues" style="margin-top:12px">${more.map(issueHTML).join('')}</div></details>` : ''}
  </section>
  ${m.passed.length ? `<section class="rp-sec"><h2>Already good</h2><ul class="passed">${m.passed.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>` : ''}
  <section class="cta"><div><h2>Want these fixed?</h2><p>${esc(price.name)} from ${esc(price.price)}, usually done in ${esc(price.days)} days.</p></div><button class="btn y" type="button" data-act="fix">Get a quote</button></section>
  ${C.adsenseClient ? `<div class="adslot"><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(C.adsenseClient)}" data-ad-format="auto" data-full-width-responsive="true"></ins></div>` : ''}`;
  R.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => $$('.ring .vl', R).forEach((c) => { c.style.strokeDashoffset = c.dataset.off; })));
  if (C.adsenseClient) loadAds();
  if (!opt.sample) { const hw = $('#hw'); if (hw && !hw.value) hw.value = m.url; }
  if (opt.scroll !== false) { R.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); R.focus({ preventScroll: true }); }
}
$('#report').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b || !current) return;
  const st = $('#actstat'), act = b.dataset.act;
  if (act === 'fix') { const hw = $('#hw'); if (hw && !current.sample) hw.value = current.url; $('#hire').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); setTimeout(() => $('#hn').focus({ preventScroll: true }), 500); }
  if (act === 'share') { const ok = await copy(shareLink(current)); st.textContent = ok ? 'Link copied. Anyone who opens it sees a fresh live test of this site.' : shareLink(current); }
  if (act === 'email') openMail(current);
  if (act === 'print') { try { window.print(); } catch { st.textContent = 'Use your browser’s Print menu and choose “Save as PDF”.'; } }
});
async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok; } }
let adsLoaded = false;
function loadAds() {
  if (!adsLoaded) { adsLoaded = true; const s = document.createElement('script'); s.async = true; s.crossOrigin = 'anonymous'; s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(C.adsenseClient); document.head.append(s); }
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch {}
}

/* ---------- running a check, with a progress screen ---------- */
let running = null;
function progress(title) {
  const run = $('#run'), steps = $$('#steps li'), bar = $('#barfill'), timer = $('#timer'); const t0 = Date.now();
  $('#runh').textContent = title; run.hidden = false; $('#report').hidden = true;
  steps.forEach((s) => s.className = ''); bar.style.width = '0%';
  const at = [0, 3, 8, 13, 19];
  const tick = () => {
    const s = (Date.now() - t0) / 1000; timer.textContent = Math.floor(s) + ' s';
    const k = at.filter((x) => s >= x).length - 1;
    steps.forEach((el, i) => el.className = i < k ? 'done' : i === k ? 'on' : '');
    bar.style.width = Math.min(95, 100 * (1 - Math.exp(-s / 14))).toFixed(1) + '%';
  };
  tick(); const iv = setInterval(tick, 250);
  run.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  return { done() { clearInterval(iv); steps.forEach((s) => s.className = 'done'); bar.style.width = '100%'; return new Promise((r) => setTimeout(() => { run.hidden = true; r(); }, reduce ? 0 : 450)); }, stop() { clearInterval(iv); run.hidden = true; } };
}
function showError(msg, url) {
  const R = $('#report'); current = null;
  R.innerHTML = `<div class="rp-err rv"><h2>That check didn’t work</h2><p>${esc(msg)}</p><div class="row"><button class="btn" type="button" id="retry">Try again</button><button class="btn line" type="button" id="errdemo">See a sample report</button></div></div>`;
  R.hidden = false; $('#retry').onclick = () => check(url, strategy()); $('#errdemo').onclick = demo;
  R.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
}
const strategy = () => ($('input[name="s"]:checked') || {}).value || 'mobile';
async function check(url, strat) {
  if (running) running.abort(); const ctl = new AbortController(); running = ctl;
  const pr = progress('Checking ' + hostOf(url) + '…'); $('#go').disabled = true;
  try {
    const data = await psi(url, strat, ctl.signal); if (ctl.signal.aborted) return;
    const m = analyse(data, strat); await pr.done(); renderReport(m);
    try { history.replaceState(null, '', '?url=' + encodeURIComponent(short(url)).replace(/%2F/g, '/') + (strat === 'desktop' ? '&s=desktop' : '')); } catch {}
    document.title = `${m.grade} · ${m.host} – Fixlist website checkup`;
  } catch (e) { pr.stop(); if (!ctl.signal.aborted) showError(e.message, url); }
  finally { $('#go').disabled = false; if (running === ctl) running = null; }
}
function loadSample() {
  if (window.FIXLIST_SAMPLE) return Promise.resolve(window.FIXLIST_SAMPLE);
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'assets/sample.js'; s.onload = () => res(window.FIXLIST_SAMPLE); s.onerror = rej; document.head.append(s); });
}
async function demo() {
  const pr = progress('Checking sunrise-dental.example…');
  const data = await loadSample(); await new Promise((r) => setTimeout(r, reduce ? 0 : 2200));
  const m = analyse(data, 'mobile'); m.sample = true; await pr.done(); renderReport(m, { sample: true });
}
$('#checkf').addEventListener('submit', (e) => {
  e.preventDefault(); const err = $('#ferr'); err.hidden = true;
  try { const u = normUrl($('#u').value); $('#u').value = u.replace(/^https:\/\//, '').replace(/\/$/, ''); check(u, strategy()); }
  catch (x) { err.textContent = x.message; err.hidden = false; $('#u').focus(); }
});
$('#demo').addEventListener('click', demo);
$('#preview').addEventListener('click', demo);

/* ---------- lead finder (batch) ---------- */
const leads = new Map(); let batchCtl = null;
function leadRow(u, state, m, err) {
  const id = 'L' + btoa(unescape(encodeURIComponent(u))).replace(/[^a-z0-9]/gi, '').slice(0, 24);
  let tr = document.getElementById(id); if (!tr) { tr = document.createElement('tr'); tr.id = id; $('#leadb').append(tr); }
  tr.className = state === 'done' ? '' : 'wait';
  if (state !== 'done') { tr.innerHTML = `<td class="site">${esc(hostOf(u))}</td><td></td><td class="n"></td><td class="n"></td><td class="prob">${state === 'err' ? '<span class="c-bad">' + esc(err) + '</span>' : state === 'run' ? 'Checking…' : 'Waiting'}</td><td class="acts-c"></td>`; return tr; }
  tr.dataset.score = m.overall;
  tr.innerHTML = `<td class="site">${esc(m.host)}</td><td><span class="g">${m.grade}</span></td><td class="n c-${tone(m.scores.perf)}">${m.scores.perf ?? '–'}</td><td class="n">${m.lcpMs ? sec(m.lcpMs) : '–'}</td><td class="prob">${esc(m.issues[0]?.title || 'No major problems')}</td><td class="acts-c"><div class="acts"><button class="btn line sm" type="button" data-lr="${esc(u)}">Report</button><button class="btn sm" type="button" data-le="${esc(u)}">Write email</button></div></td>`;
  return tr;
}
function sortLeads() { const tb = $('#leadb'); [...tb.children].sort((a, b) => (a.dataset.score ?? 999) - (b.dataset.score ?? 999)).forEach((r) => tb.append(r)); }
$('#bgo').addEventListener('click', async () => {
  const raw = $('#bl').value.split(/[\s,;]+/).filter(Boolean); const list = []; const bad = [];
  for (const r of raw) { try { const u = normUrl(r); if (!list.includes(u)) list.push(u); } catch { bad.push(r); } }
  const stat = $('#bstat');
  if (!list.length) { stat.textContent = 'Add at least one website address.'; return; }
  if (list.length > 10) { stat.textContent = 'Checking the first 10. Run the rest after.'; list.length = 10; }
  batchCtl = new AbortController(); const sig = batchCtl.signal;
  $('#leadt').hidden = false; $('#leadx').hidden = false; $('#bgo').disabled = true; $('#bstop').hidden = false;
  list.forEach((u) => leadRow(u, 'wait'));
  let i = 0, done = 0; const strat = strategy();
  const worker = async () => {
    while (i < list.length && !sig.aborted) {
      const u = list[i++]; leadRow(u, 'run');
      try { const m = analyse(await psi(u, strat, sig), strat); leads.set(u, m); leadRow(u, 'done', m); sortLeads(); }
      catch (e) { if (sig.aborted) { leadRow(u, 'err', null, 'Stopped'); break; } leadRow(u, 'err', null, e.message.split('.')[0]); }
      done++; stat.textContent = `${done} of ${list.length} checked${bad.length ? ` · skipped: ${bad.join(', ')}` : ''}`;
    }
  };
  stat.textContent = `0 of ${list.length} checked`;
  await Promise.all(Array.from({ length: C.psiKey ? 2 : 1 }, worker));
  $('#bgo').disabled = false; $('#bstop').hidden = true;
});
$('#bstop').addEventListener('click', () => batchCtl && batchCtl.abort());
$('#leadb').addEventListener('click', (e) => {
  const r = e.target.closest('[data-lr]'), w = e.target.closest('[data-le]');
  if (r) renderReport(leads.get(r.dataset.lr)); if (w) openMail(leads.get(w.dataset.le));
});
function csv() {
  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const rows = [['website', 'grade', 'overall', 'speed', 'google', 'accessibility', 'safety', 'main_content_seconds', 'top_problems', 'report_link']];
  for (const m of [...leads.values()].sort((a, b) => a.overall - b.overall)) rows.push([m.url, m.grade, m.overall, m.scores.perf, m.scores.seo, m.scores.a11y, m.scores.bp, m.lcpMs ? (m.lcpMs / 1000).toFixed(1) : '', m.issues.slice(0, 3).map((x) => x.title).join(' | '), shareLink(m)]);
  return rows.map((r) => r.map(q).join(',')).join('\n');
}
$('#csv').addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = 'fixlist-leads.csv'; document.body.append(a); a.click(); a.remove(); });
$('#csvc').addEventListener('click', async () => { $('#bstat').textContent = (await copy(csv())) ? 'Copied. Paste it into Google Sheets or Excel.' : 'Copy failed, use Download instead.'; });

/* ---------- cold email writer ---------- */
let mailFor = null, dirty = false, lastFocus = null;
const mailEls = { to: $('#mto'), name: $('#mname'), me: $('#mme'), price: $('#mprice'), sub: $('#msub'), text: $('#mtext') };
mailEls.price.innerHTML = PKGS.map((p, i) => `<option value="${i}">${esc(p.name)} · ${esc(p.price)}</option>`).join('');
function compose() {
  const m = mailFor; if (!m) return;
  const p = PKGS[+mailEls.price.value] || PKGS[0], me = mailEls.me.value.trim() || OWNER.firstName || 'Your name';
  const hi = mailEls.name.value.trim() ? 'Hi ' + mailEls.name.value.trim() + ',' : 'Hi there,';
  const pts = m.issues.slice(0, 3).map((x) => '• ' + x.title);
  const speed = m.lcpMs > 2500 ? `On a phone, the main content takes about ${sec(m.lcpMs)} to appear. Google counts under 2.5 s as good, so some visitors leave before they see anything.` : `Overall it scored ${m.grade} (${m.overall}/100) in Google’s Lighthouse test.`;
  mailEls.sub.value = `Quick note about ${m.host}${m.strategy === 'mobile' ? ' on phones' : ''}`;
  mailEls.text.value = [hi, '', `I ran a free checkup on ${m.host} and a few things stood out:`, '', ...(pts.length ? pts : ['• A few small speed and search improvements']), '', speed, '',
    `Here’s the full report. It reruns the test live, so you’ll see your own real numbers: ${shareLink(m)}`, '',
    `I’m ${me}, a web developer${OWNER.portfolio ? ' (' + OWNER.portfolio.replace(/^https?:\/\//, '') + ')' : ''}. I can fix this for a flat ${p.price}, usually within ${p.days} days, and you pay the second half once you’ve seen the before-and-after.`, '',
    'Would it help if I sent a short plan?', '', me, OWNER.portfolio || '', '', '(If this isn’t useful, just reply “no thanks” and I won’t email again.)'].join('\n');
  dirty = false; updateMailto();
}
function updateMailto() { mailEls.open = $('#mopen'); mailEls.open.href = 'mailto:' + encodeURIComponent(mailEls.to.value.trim()).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(mailEls.sub.value) + '&body=' + encodeURIComponent(mailEls.text.value); }
function openMail(m) {
  if (!m) return; mailFor = m; lastFocus = document.activeElement;
  mailEls.me.value = store.get('me', OWNER.firstName || ''); mailEls.price.value = String(store.get('pkg', C.emailPackage || 0));
  mailEls.to.value = ''; mailEls.name.value = ''; $('#mstat').textContent = ''; $('#mail-h').textContent = 'Cold email to ' + m.host;
  compose(); $('#mail').hidden = false; document.body.style.overflow = 'hidden'; mailEls.to.focus();
}
function closeMail() { $('#mail').hidden = true; document.body.style.overflow = ''; if (lastFocus) lastFocus.focus({ preventScroll: true }); }
[mailEls.name, mailEls.me, mailEls.price].forEach((el) => el.addEventListener('input', () => { store.set('me', mailEls.me.value.trim()); store.set('pkg', +mailEls.price.value); if (!dirty) compose(); else updateMailto(); }));
[mailEls.text, mailEls.sub].forEach((el) => el.addEventListener('input', () => { dirty = true; updateMailto(); }));
mailEls.to.addEventListener('input', updateMailto);
$('#mcopy').addEventListener('click', async () => { $('#mstat').textContent = (await copy('Subject: ' + mailEls.sub.value + '\n\n' + mailEls.text.value)) ? 'Copied.' : 'Select the text and copy it manually.'; });
$('#mclose').addEventListener('click', closeMail);
$('#mail').addEventListener('pointerdown', (e) => { if (e.target.id === 'mail') closeMail(); });
document.addEventListener('keydown', (e) => {
  if ($('#mail').hidden) return;
  if (e.key === 'Escape') closeMail();
  if (e.key === 'Tab') { const f = $$('input,select,textarea,button,a[href]', $('#mail')).filter((x) => x.offsetParent); const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); } }
});

/* ---------- hire section ---------- */
$('#pk').innerHTML = PKGS.map((p, i) => `<div class="pkc rv" style="--i:${i}"><h3>${esc(p.name)}</h3><p class="price">${esc(p.price)}</p><p class="days">Usually ${esc(p.days)} days</p><ul>${(p.points || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul><button class="btn ${i === 0 ? 'y' : 'line'}" type="button" data-pk="${i}">Choose</button></div>`).join('');
$('#hp').innerHTML = PKGS.map((p, i) => `<option value="${esc(p.name)}">${esc(p.name)} · ${esc(p.price)}</option>`).join('') + '<option value="Not sure yet">Not sure yet</option>';
$('#pk').addEventListener('click', (e) => { const b = e.target.closest('[data-pk]'); if (!b) return; $('#hp').selectedIndex = +b.dataset.pk; $('#hn').focus(); });
$('#hiref').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, st = $('#hstat'), fd = Object.fromEntries(new FormData(f));
  if (!fd.name.trim() || !/^\S+@\S+\.\S+$/.test(fd.email)) { st.innerHTML = '<span class="c-bad">Add your name and a valid email.</span>'; return; }
  const body = `Name: ${fd.name}\nEmail: ${fd.email}\nWebsite: ${fd.website}\nNeeds: ${fd.package}\n\n${fd.message}${current && !current.sample ? `\n\nFixlist report: grade ${current.grade} (${current.overall}/100) ${shareLink(current)}` : ''}`;
  if (!C.web3formsKey) { location.href = `mailto:${OWNER.email || ''}?subject=${encodeURIComponent('Website fix: ' + (fd.website || fd.name))}&body=${encodeURIComponent(body)}`; st.textContent = 'Your email app should open with the message ready to send.'; return; }
  $('#hsend').disabled = true; st.textContent = 'Sending…';
  try {
    const r = await fetch('https://api.web3forms.com/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ access_key: C.web3formsKey, subject: 'Fixlist: ' + (fd.package || 'website fix') + ' for ' + (fd.website || fd.name), from_name: 'Fixlist', replyto: fd.email, botcheck: fd.botcheck || '', message: body, name: fd.name, email: fd.email }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error(j.message || 'failed');
    st.innerHTML = '<span class="c-ok">Thanks! I’ll reply within a day.</span>'; f.reset();
  } catch { st.innerHTML = `<span class="c-bad">Couldn’t send. Email me at <a href="mailto:${esc(OWNER.email)}">${esc(OWNER.email)}</a> instead.</span>`; }
  finally { $('#hsend').disabled = false; }
});

/* ---------- small bits ---------- */
if (OWNER.portfolio) { const a = $('#ownerlink'); a.href = OWNER.portfolio; a.textContent = OWNER.name || a.textContent; }
if (C.tipUrl) $('#tip').innerHTML = ` · <a href="${esc(C.tipUrl)}" target="_blank" rel="noopener">Support this tool</a>`;
const q = new URLSearchParams(location.search);
if (q.has('demo')) demo();
else if (q.get('url')) { try { const u = normUrl(q.get('url')); $('#u').value = u.replace(/^https:\/\//, '').replace(/\/$/, ''); if (q.get('s') === 'desktop') { const d = $('input[name="s"][value="desktop"]'); if (d) d.checked = true; } check(u, strategy()); } catch {} }
})();
