const PRICE_SIGNAL_REGEX = /(?:\u20b9|rs\.?|inr|\b(?:lakh|lac|crore|cr)\b)/i;
const AREA_SIGNAL_REGEX = /\b\d[\d,.]*\s*(sq\.?\s*ft|sqft|sq yd|sqyd|acre|acres|sqm|sq m)\b/i;
const PROPERTY_SIGNAL_REGEX = /\b(bhk|flat|apartment|plot|land|villa|shop|office|warehouse|hostel|pg)\b/i;
const STRONG_BLOCK_PATTERNS = [
  /captcha/i,
  /verify you are human/i,
  /press and hold/i,
  /unusual traffic/i,
  /access denied/i,
  /request blocked/i,
  /temporarily blocked/i,
  /forbidden/i,
  /login required/i,
  /sign in to continue/i,
  /complete the security check/i,
  /detected unusual activity/i
];

const normalizeText = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
const unique = (values = []) => [...new Set(values.filter(Boolean).map((value) => normalizeText(value)))];

class UniversalExtractorService {
  async prepareResultsPage(page) {
    await page.waitForTimeout(1200);

    for (let step = 0; step < 3; step += 1) {
      await page
        .evaluate((stepIndex) => {
          window.scrollTo({
            top: Math.round(window.innerHeight * 0.8 * (stepIndex + 1)),
            behavior: "smooth"
          });
        }, step)
        .catch(() => {});
      await page.waitForTimeout(700);
    }

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" })).catch(() => {});
    await page.waitForTimeout(600);
  }

  async findSearchBox(page) {
    const selectors = [
      "input[type='search']",
      "input[placeholder*='search' i]",
      "input[placeholder*='city' i]",
      "input[placeholder*='location' i]",
      "input[placeholder*='locality' i]",
      "input[aria-label*='search' i]",
      "input[name*='search' i]",
      "input[name*='query' i]",
      "input[type='text']"
    ];

    for (const selector of selectors) {
      const locator = page.locator(selector);
      const count = await locator.count();
      for (let index = 0; index < Math.min(count, 6); index += 1) {
        const candidate = locator.nth(index);
        const visible = await candidate.isVisible().catch(() => false);
        if (visible) {
          return candidate;
        }
      }
    }

    return null;
  }

  async performSearch(page, keyword) {
    const searchBox = await this.findSearchBox(page);
    if (searchBox) {
      await searchBox.click({ timeout: 3000 }).catch(() => {});
      await searchBox.fill("");
      await searchBox.fill(keyword);
      await searchBox.press("Enter").catch(() => {});

      const searchButtons = [
        "button[type='submit']",
        "button[aria-label*='search' i]",
        "[role='button'][aria-label*='search' i]",
        "button:has-text('Search')",
        "button:has-text('Find')"
      ];

      for (const selector of searchButtons) {
        const button = page.locator(selector).first();
        const visible = await button.isVisible().catch(() => false);
        if (visible) {
          await button.click({ timeout: 3000 }).catch(() => {});
          break;
        }
      }

      await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2000);
      return true;
    }

    await this.navigateVisibleUi(page, keyword);
    return false;
  }

  async navigateVisibleUi(page, keyword) {
    const tokens = unique(keyword.split(/\s+/).filter((token) => token.length > 2));
    const buttonLike = page.locator("a,button,[role='button']");
    const count = await buttonLike.count().catch(() => 0);

    for (let index = 0; index < Math.min(count, 40); index += 1) {
      const candidate = buttonLike.nth(index);
      const visible = await candidate.isVisible().catch(() => false);
      if (!visible) {
        continue;
      }

      const text = normalizeText((await candidate.innerText().catch(() => "")) || "");
      if (!text) {
        continue;
      }

      if (tokens.some((token) => text.toLowerCase().includes(token.toLowerCase()))) {
        await candidate.click({ timeout: 3000 }).catch(() => {});
        await page.waitForLoadState("domcontentloaded", { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(1500);
        return;
      }
    }
  }

  async extractListingCards(page, options = {}) {
    const cityName = typeof options === "string" ? options : options.cityName || "";
    const sourceRootUrl = typeof options === "object" ? options.sourceRootUrl || "" : "";
    await this.prepareResultsPage(page);

    const cards = await page.evaluate(
      ({ cityNameValue, sourceRootUrlValue }) => {
        const normalize = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
        const uniqueValues = (values = []) => [...new Set(values.filter(Boolean))];
        const safeHost = (value) => {
          try {
            return new URL(value).hostname.replace(/^www\./i, "").toLowerCase();
          } catch {
            return "";
          }
        };
        const toAbsoluteUrl = (value) => {
          try {
            return new URL(value, window.location.href).toString();
          } catch {
            return "";
          }
        };
        const getVisibleText = (node) => normalize(node?.innerText || node?.textContent || "");
        const blockedUrlPatterns = [
          /support\./i,
          /freshdesk/i,
          /help/i,
          /contact/i,
          /ticket/i,
          /knowledge-base/i,
          /faq/i,
          /urldefense/i,
          /login/i,
          /signup/i,
          /privacy/i,
          /terms/i,
          /news/i,
          /blog/i
        ];
        const blockedTextPatterns = [
          /contact support/i,
          /help center/i,
          /submit a ticket/i,
          /knowledge base/i,
          /reference id/i,
          /skip to main content/i,
          /how can we help you/i
        ];
        const genericTitlePatterns = [
          /^contact support$/i,
          /^help center$/i,
          /^read more$/i,
          /^view details$/i,
          /^learn more$/i
        ];
        const nodeSelectors = [
          "[data-testid*='card']",
          "[class*='card']",
          "[class*='listing']",
          "[class*='property']",
          "[class*='result']",
          "article",
          "li",
          "section",
          "div"
        ];
        const nodes = Array.from(document.querySelectorAll(nodeSelectors.join(","))).slice(0, 600);
        const seen = new Set();
        const cityToken = normalize(cityNameValue).toLowerCase();
        const sourceHost = safeHost(sourceRootUrlValue || window.location.href);
        const results = [];

        for (const node of nodes) {
          const rect = node.getBoundingClientRect();
          if (
            !rect.width ||
            !rect.height ||
            rect.width < 180 ||
            rect.height < 80 ||
            rect.height > window.innerHeight * 1.8
          ) {
            continue;
          }

          const style = window.getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
            continue;
          }

          const text = getVisibleText(node);
          if (text.length < 25 || text.length > 1500) {
            continue;
          }

          if (blockedTextPatterns.some((pattern) => pattern.test(text))) {
            continue;
          }

          const anchor = node.matches("a[href]") ? node : node.querySelector("a[href]");
          let detailUrl = anchor ? toAbsoluteUrl(anchor.getAttribute("href")) : "";
          if (detailUrl) {
            const detailHost = safeHost(detailUrl);
            const sameSource = detailHost && sourceHost && detailHost === sourceHost;
            if (!sameSource || blockedUrlPatterns.some((pattern) => pattern.test(detailUrl))) {
              detailUrl = "";
            }
          }
          const score =
            Number(/(?:\u20b9|rs\.?|inr|\b(?:lakh|lac|crore|cr)\b)/i.test(text)) * 2 +
            Number(/\b\d[\d,.]*\s*(?:sq\.?\s*ft|sqft|sq yd|sqyd|acre|acres|sqm|sq m)\b/i.test(text)) * 2 +
            Number(/\b(bhk|flat|apartment|plot|land|villa|shop|office|warehouse|hostel|pg)\b/i.test(text)) +
            Number(cityToken ? text.toLowerCase().includes(cityToken) : false) +
            Number(Boolean(detailUrl)) * 2;

          if (score < 4) {
            continue;
          }

          const title =
            getVisibleText(node.querySelector("h1,h2,h3,h4,[class*='title'],[class*='name'],a[title]")) ||
            getVisibleText(anchor) ||
            text.split("|")[0] ||
            text.split("\n")[0];
          if (!title || genericTitlePatterns.some((pattern) => pattern.test(title))) {
            continue;
          }
          const priceText = normalize(
            text.match(/(?:\u20b9|rs\.?|inr)\s*[\d,.]+(?:\s*(?:crore|cr|lakh|lac|lakhs|lacs|thousand|k|million))?/i)?.[0] ||
              text.match(/[\d,.]+\s*(?:crore|cr|lakh|lac|lakhs|lacs)/i)?.[0] ||
              ""
          );
          const areaText = normalize(
            text.match(/\b\d[\d,.]*\s*(?:sq\.?\s*ft|sqft|sq yd|sqyd|acre|acres|sqm|sq m)\b/i)?.[0] ||
              ""
          );
          const locationText =
            getVisibleText(node.querySelector("[class*='location'],[class*='locality'],[class*='address']")) ||
            text
              .split("\n")
              .map((line) => normalize(line))
              .find((line) => cityToken && line.toLowerCase().includes(cityToken)) ||
            "";
          const shortDescription =
            getVisibleText(node.querySelector("p,[class*='description'],[class*='summary']")) ||
            text.slice(0, 240);
          const imageUrls = uniqueValues(
            Array.from(node.querySelectorAll("img"))
              .map(
                (img) =>
                  img.getAttribute("src") ||
                  img.getAttribute("data-src") ||
                  img.getAttribute("data-lazy-src")
              )
              .filter(Boolean)
              .map((src) => toAbsoluteUrl(src))
          );

          const signature = detailUrl || `${title}|${priceText}|${locationText}`;
          if (seen.has(signature)) {
            continue;
          }

          const hasStrongSignals =
            Boolean(priceText) ||
            Boolean(areaText) ||
            /\b\d+\s*(?:bhk|bed|bath)\b/i.test(text) ||
            imageUrls.length > 0;
          if (!hasStrongSignals && !detailUrl) {
            continue;
          }

          seen.add(signature);

          results.push({
            title: normalize(title),
            priceText,
            areaText,
            locationText: normalize(locationText),
            shortDescription: normalize(shortDescription),
            imageUrls,
            detailUrl
          });

          if (results.length >= 40) {
            break;
          }
        }

        return results;
      },
      { cityNameValue: cityName, sourceRootUrlValue: sourceRootUrl }
    );

    return cards.filter((card) => card.title || card.detailUrl);
  }

  async goToNextPage(page, visitedPageUrls = new Set()) {
    const currentUrl = page.url();
    const selectors = [
      "a[rel='next']",
      "a[aria-label*='next' i]",
      "button[aria-label*='next' i]",
      "[role='button'][aria-label*='next' i]",
      "a:has-text('Next')",
      "button:has-text('Next')",
      "a:has-text('>')",
      "button:has-text('>')",
      "a:has-text('›')",
      "button:has-text('›')"
    ];

    for (const selector of selectors) {
      const locator = page.locator(selector);
      const count = await locator.count().catch(() => 0);

      for (let index = 0; index < Math.min(count, 5); index += 1) {
        const candidate = locator.nth(index);
        const visible = await candidate.isVisible().catch(() => false);
        if (!visible) {
          continue;
        }

        const href = await candidate.getAttribute("href").catch(() => "");
        if (href) {
          try {
            const nextUrl = new URL(href, currentUrl).toString();
            if (nextUrl !== currentUrl && !visitedPageUrls.has(nextUrl)) {
              await page.goto(nextUrl, {
                waitUntil: "domcontentloaded",
                timeout: 45000
              });
              await page.waitForTimeout(1500);
              return {
                moved: true,
                url: page.url()
              };
            }
          } catch {
            // Ignore invalid hrefs and continue.
          }
        }

        await candidate.click({ timeout: 4000 }).catch(() => {});
        await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);

        if (page.url() !== currentUrl && !visitedPageUrls.has(page.url())) {
          return {
            moved: true,
            url: page.url()
          };
        }
      }
    }

    return {
      moved: false,
      url: currentUrl
    };
  }

  async extractDetailPage(page, url) {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 45000
    });
    await page.waitForTimeout(1500);

    const blocked = await this.detectBlockedPage(page, response?.status());
    if (blocked.blocked) {
      const error = new Error(blocked.reason);
      error.code = "BLOCKED_PAGE";
      throw error;
    }

    const [rawText, keyValuePairs, imageUrls, pageData] = await Promise.all([
      page.locator("body").innerText().catch(() => ""),
      this.extractKeyValuePairs(page),
      this.extractImages(page),
      page.evaluate(() => {
        const normalize = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
        const title =
          normalize(document.querySelector("h1,h2,[class*='title'],[class*='heading']")?.textContent || "") ||
          normalize(document.title || "");
        const description =
          normalize(
            document.querySelector("[class*='description'],[data-testid*='description']")?.textContent || ""
          ) ||
          normalize(document.querySelector("meta[name='description']")?.getAttribute("content") || "");
        const amenities = Array.from(document.querySelectorAll("li,span,div,a"))
          .map((node) => normalize(node.textContent || ""))
          .filter(
            (value) =>
              value &&
              value.length < 80 &&
              /\b(parking|lift|pool|garden|security|gym|club|water|power|wifi|furnished|balcony)\b/i.test(value)
          )
          .slice(0, 20);
        const priceText = normalize(
          document.body.innerText.match(
            /(?:\u20b9|rs\.?|inr)\s*[\d,.]+(?:\s*(?:crore|cr|lakh|lac|lakhs|lacs|thousand|k|million))?/i
          )?.[0] || ""
        );
        const areaText = normalize(
          document.body.innerText.match(/\b\d[\d,.]*\s*(?:sq\.?\s*ft|sqft|sq yd|sqyd|acre|acres|sqm|sq m)\b/i)?.[0] ||
            ""
        );
        return {
          title,
          description,
          amenities,
          priceText,
          areaText
        };
      })
    ]);

    return {
      title: pageData.title,
      rawText: normalizeText(rawText),
      keyValuePairs,
      imageUrls,
      amenities: unique(pageData.amenities),
      description: pageData.description,
      priceText: pageData.priceText,
      areaText: pageData.areaText,
      sourceUrl: page.url()
    };
  }

  async extractKeyValuePairs(page) {
    return page.evaluate(() => {
      const normalize = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
      const pairs = {};

      const addPair = (key, value) => {
        const normalizedKey = normalize(key).replace(/[:\-]+$/, "");
        const normalizedValue = normalize(value);
        if (!normalizedKey || !normalizedValue || normalizedKey.length > 60 || normalizedValue.length > 160) {
          return;
        }
        if (!pairs[normalizedKey]) {
          pairs[normalizedKey] = normalizedValue;
        }
      };

      document.querySelectorAll("table tr").forEach((row) => {
        const cells = Array.from(row.querySelectorAll("th,td"));
        if (cells.length >= 2) {
          addPair(cells[0].textContent || "", cells[1].textContent || "");
        }
      });

      document.querySelectorAll("dl").forEach((list) => {
        const terms = Array.from(list.querySelectorAll("dt"));
        terms.forEach((term) => {
          addPair(term.textContent || "", term.nextElementSibling?.textContent || "");
        });
      });

      document.querySelectorAll("li,p,div,span").forEach((node) => {
        const text = normalize(node.textContent || "");
        if (!text.includes(":")) {
          return;
        }
        const [key, ...rest] = text.split(":");
        addPair(key, rest.join(":"));
      });

      return pairs;
    });
  }

  async extractImages(page) {
    return page.evaluate(() => {
      const normalizeUrl = (value) => {
        try {
          return new URL(value, window.location.href).toString();
        } catch {
          return "";
        }
      };
      const values = [];

      document.querySelectorAll("img").forEach((img) => {
        values.push(img.getAttribute("src"));
        values.push(img.getAttribute("data-src"));
        values.push(img.getAttribute("data-lazy-src"));
      });

      document.querySelectorAll("source[srcset]").forEach((source) => {
        const srcset = source.getAttribute("srcset") || "";
        srcset.split(",").forEach((entry) => values.push(entry.trim().split(" ")[0]));
      });

      return [...new Set(values.filter(Boolean).map((value) => normalizeUrl(value)).filter((value) => /^https?:\/\//i.test(value)))].slice(0, 25);
    });
  }

  async detectBlockedPage(page, statusCode = 0) {
    const title = normalizeText(await page.title().catch(() => ""));
    const bodyText = normalizeText(await page.locator("body").innerText().catch(() => "")).slice(0, 4000);
    const combined = `${title} ${bodyText}`.toLowerCase();

    const hasListingSignals =
      PRICE_SIGNAL_REGEX.test(bodyText) ||
      AREA_SIGNAL_REGEX.test(bodyText) ||
      PROPERTY_SIGNAL_REGEX.test(bodyText);

    const matchedPattern = STRONG_BLOCK_PATTERNS.find((pattern) => pattern.test(combined));
    if (matchedPattern && !hasListingSignals) {
      return {
        blocked: true,
        reason: `Blocked page detected: ${matchedPattern.source.replace(/\\b|\(\?:|\)|\\/g, " ").replace(/\s+/g, " ").trim()}.`
      };
    }

    if ([401, 403, 406, 429].includes(Number(statusCode)) && !hasListingSignals) {
      return {
        blocked: true,
        reason: `Blocked page detected with HTTP ${statusCode}.`
      };
    }

    return {
      blocked: false,
      reason: ""
    };
  }
}

export const universalExtractorService = new UniversalExtractorService();
