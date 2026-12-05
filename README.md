# Fixlist: free website checkup

Paste a website and in about 30 seconds Fixlist shows how fast it loads on a phone, what stops Google from showing it, and exactly what to fix, in plain English. No sign-up, and nothing is stored.

**[Try Fixlist at check.ruhrbin.site](https://check.ruhrbin.site/)** · [Case study](https://ruhrbin.site/projects/fixlist)

![Fixlist home page: a website checkup form next to a sample report grading a site C, 5.4 seconds to load on a phone, with a ranked fix list](.github/preview.webp)

## What it does

- **Real measurements.** Fixlist asks Google PageSpeed Insights to load the page with Lighthouse, the same engine as Chrome's own audit, on a simulated mid-range phone or a computer.
- **A report anyone can read.** A letter grade, how long the main content takes to show on a phone, and four scores: Speed, Google (search basics), Access (accessibility) and Safety (security and best practice).
- **A fix list ranked by impact.** Every problem becomes one plain-English line marked High or Medium, for example "Photos are 3.4 MB larger than needed".
- **Real-visitor data.** When Google has Core Web Vitals from real Chrome visitors to the site, Fixlist shows those too.
- **Share or save.** Share a report by link (the link runs the check again, live) or save it as a PDF.
- **Freelancer mode.** Check up to 10 websites one by one, rank the worst first, export the table as CSV, and draft a personal cold email from each site's real report.

![A Fixlist report for a sample dental clinic: grade C, 5.4 seconds before the main content shows, and scores for Speed, Google, Access and Safety](.github/report.webp)

## How it works

Fixlist is a static site: HTML, CSS and plain JavaScript, with no framework, no build step and no database. The check runs between your browser and the Google PageSpeed Insights API v5. It is hosted on GitHub Pages at `check.ruhrbin.site`.

```
index.html       the page
assets/app.js    the checkup, the report, the batch checker and the email writer
assets/sample.js the sample report shown on the home page
assets/style.css styles
config.js        your settings (the only file you need to edit)
privacy.html     privacy page
```

## Run your own copy

1. Fork this repository.
2. Edit `config.js`:
   - `siteUrl`: where your copy will live.
   - `owner`: your name, email and portfolio. They appear in the "Get it fixed" section and in the emails the tool drafts.
   - `psiKey`: a free Google PageSpeed Insights API key (25,000 checks a day). Without one, checks use Google's shared quota, which often runs out. Create it in the [Google Cloud console](https://console.cloud.google.com/apis/credentials) and enable the PageSpeed Insights API. **Restrict the key**: under Application restrictions, allow only your site's address (for example `https://check.example.com/*`), and under API restrictions, allow only the PageSpeed Insights API. The key is visible to anyone who opens the site, so the restrictions are what keep it safe.
   - `web3formsKey` (optional): a free [Web3Forms](https://web3forms.com/) key, so the hire form emails you. Without it, the form opens the visitor's email app.
   - `packages`: the services and prices you offer.
3. Change `CNAME`, `robots.txt` and `sitemap.xml` to your own domain, or delete `CNAME` to use the `github.io` address.
4. In the repository, open **Settings → Pages** and publish from the `main` branch.

To try it on your computer, serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Author

Made by **Rakib Ul Hasan Rabin** ([ruhrbin.site](https://ruhrbin.site), [@RuHRabin](https://x.com/RuHRabin)). If you want a site that loads fast on phones and shows up on Google, see the [services and prices](https://ruhrbin.site/#services).

## License

[Mozilla Public License 2.0](LICENSE).
