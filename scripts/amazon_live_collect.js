const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const DEFAULT_EXECUTABLE =
  "/Users/gaotianlei/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell";

function argValue(name, fallback = "") {
  const prefix = `--${name}=`;
  const hit = process.argv.find((item) => item.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function now() {
  return new Date().toISOString();
}

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function numberFromText(value) {
  const match = String(value || "").replace(/,/g, "").match(/[0-9]+(?:\.[0-9]+)?/);
  return match ? Number(match[0]) : null;
}

function intFromText(value) {
  const text = String(value || "").replace(/,/g, "");
  const match = text.match(/[0-9]+(?:\.[0-9]+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  if (/k/i.test(text)) return Math.round(num * 1000);
  if (/m/i.test(text)) return Math.round(num * 1000000);
  return Math.round(num);
}

function bsrFromText(value) {
  const text = String(value || "").replace(/,/g, "");
  const bsrMatch = text.match(/#\s*([0-9]+)/);
  if (bsrMatch) return Number(bsrMatch[1]);
  return intFromText(text);
}

function asinFromUrl(url) {
  const match = String(url || "").match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
  return match ? match[1] : "";
}

function marketplaceHost(marketplace) {
  const hosts = {
    US: "www.amazon.com",
    UK: "www.amazon.co.uk",
    DE: "www.amazon.de",
    JP: "www.amazon.co.jp",
  };
  return hosts[marketplace] || hosts.US;
}

function buildSearchUrl(query, marketplace) {
  const host = marketplaceHost(marketplace);
  return `https://${host}/s?k=${encodeURIComponent(query)}`;
}

function searchQueryFromTitle(title, fallback) {
  const cleaned = clean(title)
    .replace(/[“”"']/g, "")
    .replace(/\b(gifts?|for|with|and|the|a|an|men|women|dad|mom|new|best|idea)\b/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\s?(inch|in|oz|pcs|pieces|pack)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter((word) => word.length > 2).slice(0, 8);
  return words.join(" ") || fallback;
}

function normalizeProduct(row, context, sourceStatus = "success") {
  const asin = row.asin || asinFromUrl(row.url);
  return {
    collectedAt: now(),
    status: sourceStatus,
    platform: "amazon",
    region: context.marketplace,
    keyword: context.query,
    asin,
    title: clean(row.title),
    brand: clean(row.brand),
    price: row.priceNumber ?? numberFromText(row.price),
    priceText: clean(row.price),
    currency: row.currency || (String(row.price || "").includes("$") ? "USD" : ""),
    rating: row.ratingNumber ?? numberFromText(row.rating),
    ratingText: clean(row.rating),
    reviewCount: row.reviewCountNumber ?? intFromText(row.reviewCount),
    reviewCountText: clean(row.reviewCount),
    bsr: row.bsr ?? null,
    variantCount: row.variantCount ?? null,
    coupon: clean(row.coupon),
    url: row.url || (asin ? `https://${marketplaceHost(context.marketplace)}/dp/${asin}` : ""),
    mainImage: row.mainImage || "",
    sellerName: clean(row.sellerName),
    stock: clean(row.stock),
    description: clean(row.description),
    sourcePage: row.sourcePage || "search",
    errorMessage: clean(row.errorMessage),
  };
}

async function gotoPage(page, url, label, outDir) {
  const result = { label, url, finalUrl: url, status: "ok", blocked: false, title: "", httpStatus: null, error: "" };
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(2500);
    result.finalUrl = page.url();
    result.httpStatus = response ? response.status() : null;
    result.title = await page.title();
    const bodyText = await page.locator("body").innerText({ timeout: 8000 }).catch(() => "");
    result.blocked = /captcha|robot check|make sure you're not a robot|enter the characters/i.test(bodyText);
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      await page.screenshot({ path: path.join(outDir, `${label}.png`), fullPage: false, timeout: 8000 }).catch(() => {});
      fs.writeFileSync(path.join(outDir, `${label}.html`), await page.content(), "utf8");
    }
  } catch (error) {
    result.status = "failed";
    result.error = error.message;
  }
  return result;
}

async function parseSearch(page, limit) {
  return await page.$$eval(
    'div[data-component-type="s-search-result"][data-asin]',
    (cards, limit) => {
      const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
      const absolute = (href) => (href ? new URL(href, location.origin).href : "");
      const numberFromText = (value) => {
        const match = String(value || "").replace(/,/g, "").match(/[0-9]+(?:\.[0-9]+)?/);
        return match ? Number(match[0]) : null;
      };
    const intFromText = (value) => {
      const text = String(value || "").replace(/,/g, "");
      const match = text.match(/[0-9]+(?:\.[0-9]+)?/);
      if (!match) return null;
      const num = Number(match[0]);
      if (/k/i.test(text)) return Math.round(num * 1000);
      if (/m/i.test(text)) return Math.round(num * 1000000);
      return Math.round(num);
    };
    const bsrFromText = (value) => {
      const text = String(value || "").replace(/,/g, "");
      const bsrMatch = text.match(/#\s*([0-9]+)/);
      if (bsrMatch) return Number(bsrMatch[1]);
      return intFromText(text);
    };
      return cards
        .slice(0, limit)
        .map((card) => {
          const asin = card.getAttribute("data-asin") || "";
          const linkEl =
            card.querySelector('[data-cy="title-recipe"] a[href*="/dp/"]') ||
            card.querySelector('a.a-link-normal[href*="/dp/"]:has(img.s-image)') ||
            card.querySelector('a.a-link-normal[href*="/dp/"]');
          const url = absolute(linkEl && linkEl.getAttribute("href"));
          const titleEl =
            card.querySelector('[data-cy="title-recipe"] h2 span') ||
            card.querySelector('[data-cy="title-recipe"] span') ||
            card.querySelector("h2 span") ||
            card.querySelector("h2");
          const priceWhole = clean(card.querySelector(".a-price .a-price-whole")?.textContent);
          const priceFraction = clean(card.querySelector(".a-price .a-price-fraction")?.textContent);
          const priceSymbol = clean(card.querySelector(".a-price .a-price-symbol")?.textContent);
          const priceOffscreen = clean(card.querySelector(".a-price .a-offscreen")?.textContent);
          const price = priceOffscreen || (priceWhole ? `${priceSymbol}${priceWhole}${priceFraction ? "." + priceFraction : ""}` : "");
          const rating = clean(card.querySelector(".a-icon-alt")?.textContent);
          const reviewEl =
            card.querySelector("a[href*='customerReviews'] .s-underline-text") ||
            card.querySelector("a[href*='customerReviews'] span") ||
            Array.from(card.querySelectorAll(".s-underline-text")).find((el) => /\([0-9,.]+[KM]?\)|[0-9,.]+[KM]?/i.test(el.textContent || ""));
          const image = card.querySelector("img.s-image")?.src || "";
          const coupon = clean(card.querySelector("[data-csa-c-coupon-component], .s-coupon-highlight-color")?.textContent);
          return {
            asin,
            title: clean((titleEl && (titleEl.textContent || titleEl.getAttribute("aria-label"))) || ""),
            price,
            priceNumber: numberFromText(price),
            currency: price.includes("$") ? "USD" : "",
            rating,
            ratingNumber: numberFromText(rating),
            reviewCount: clean(reviewEl && reviewEl.textContent),
            reviewCountNumber: intFromText(clean(reviewEl && reviewEl.textContent)),
            coupon,
            url,
            mainImage: image,
            sourcePage: "search",
          };
        })
        .filter((row) => row.asin || row.title || row.url);
    },
    limit
  ).catch(() => []);
}

async function parseDetail(page, finalUrl) {
  return await page.evaluate((finalUrl) => {
    const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
    const text = (selector) => clean(document.querySelector(selector)?.textContent || "");
    const attr = (selector, name) => document.querySelector(selector)?.getAttribute(name) || "";
    const isProductImage = (url) => {
      const value = String(url || "");
      return /^https?:\/\/[^"'\s]+amazon\.[^"'\s]+\/images\/I\//i.test(value) ||
        /^https?:\/\/m\.media-amazon\.[^"'\s]+\/images\/I\//i.test(value) ||
        /^https?:\/\/[^"'\s]+ssl-images-amazon\.[^"'\s]+\/images\/I\//i.test(value);
    };
    const normalizeImage = (url) => String(url || "").replace(/&amp;/g, "&").trim();
    const imageFromDynamicMap = (value) => {
      try {
        const parsed = JSON.parse(value || "{}");
        const urls = Object.keys(parsed).filter(isProductImage);
        return normalizeImage(urls.sort((a, b) => b.length - a.length)[0] || "");
      } catch {
        return "";
      }
    };
    const extractMainImage = () => {
      const selectors = [
        "#landingImage",
        "#imgBlkFront",
        "#ebooksImgBlkFront",
        "#main-image",
        "#imageBlock img",
        "#imgTagWrapperId img",
      ];
      for (const selector of selectors) {
        const image = document.querySelector(selector);
        if (!image) continue;
        const dynamic = image.getAttribute("data-a-dynamic-image");
        const dynamicUrl = imageFromDynamicMap(dynamic);
        if (dynamicUrl) return dynamicUrl;
        for (const attrName of ["data-old-hires", "data-a-hires", "src"]) {
          const url = normalizeImage(image.getAttribute(attrName));
          if (isProductImage(url)) return url;
        }
      }
      const html = document.documentElement.innerHTML;
      const landingMatch = html.match(/"landingImageUrl"\s*:\s*"([^"]+)"/);
      if (landingMatch && isProductImage(landingMatch[1])) return normalizeImage(landingMatch[1]);
      const colorImagesMatch = html.match(/'colorImages'\s*:\s*({[\s\S]*?})\s*,\s*'colorToAsin'/);
      if (colorImagesMatch) {
        const imageMatch = colorImagesMatch[1].match(/"hiRes"\s*:\s*"([^"]+)"|"large"\s*:\s*"([^"]+)"/);
        const url = normalizeImage(imageMatch && (imageMatch[1] || imageMatch[2]));
        if (isProductImage(url)) return url;
      }
      const ogImage = normalizeImage(attr('meta[property="og:image"]', "content"));
      if (isProductImage(ogImage)) return ogImage;
      const firstProductImage = html.match(/https?:\/\/[^"'\s]+(?:media-amazon|ssl-images-amazon)[^"'\s]+\/images\/I\/[^"'\s]+?\.(?:jpg|jpeg|png|webp)[^"'\s]*/i);
      return firstProductImage ? normalizeImage(firstProductImage[0]) : "";
    };
    const numberFromText = (value) => {
      const match = String(value || "").replace(/,/g, "").match(/[0-9]+(?:\.[0-9]+)?/);
      return match ? Number(match[0]) : null;
    };
      const intFromText = (value) => {
      const text = String(value || "").replace(/,/g, "");
      const match = text.match(/[0-9]+(?:\.[0-9]+)?/);
      if (!match) return null;
      const num = Number(match[0]);
      if (/k/i.test(text)) return Math.round(num * 1000);
      if (/m/i.test(text)) return Math.round(num * 1000000);
      return Math.round(num);
    };
    const bsrFromText = (value) => {
      const text = String(value || "").replace(/,/g, "");
      const bsrMatch = text.match(/#\s*([0-9]+)/);
      if (bsrMatch) return Number(bsrMatch[1]);
      return intFromText(text);
    };
    const asinFromUrl = (url) => {
      const match = String(url || "").match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
      return match ? match[1] : "";
    };
    const priceSelectors = [
      "#corePrice_feature_div .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
      "#corePriceDisplay_mobile_feature_div .a-price .a-offscreen",
      ".priceToPay .a-offscreen",
      "span[data-a-color='price'] .a-offscreen",
      "#tp_price_block_total_price_ww .a-offscreen",
      "#apex_desktop .a-offscreen",
      "#priceblock_ourprice",
      "#priceblock_dealprice",
      "#priceblock_saleprice",
      "#buybox .a-color-price",
      "#newBuyBoxPrice",
      ".a-price .a-offscreen",
    ];
    const price = clean(priceSelectors.map((s) => document.querySelector(s)?.textContent || "").find(Boolean) || "");
    const bullets = Array.from(document.querySelectorAll("#feature-bullets li span"))
      .map((el) => clean(el.textContent))
      .filter(Boolean)
      .filter((line) => !/make sure this fits/i.test(line));
    const ratingLabel =
      document.querySelector("#averageCustomerReviews_feature_div [aria-label*='out of 5 stars']")?.getAttribute("aria-label") ||
      text("#acrPopover .a-icon-alt");
    const reviewText = text("#acrCustomerReviewText");
    const bsrText = text("#SalesRank") || clean(Array.from(document.querySelectorAll("#productDetails_detailBullets_sections1 tr, #detailBulletsWrapper_feature_div li"))
      .map((el) => el.textContent || "")
      .find((line) => /Best Sellers Rank|BSR/i.test(line)) || "");
    const variantCount =
      new Set(
        Array.from(document.querySelectorAll(
          "#variation_color_name li[data-asin], #variation_size_name li[data-asin], #twister li[data-asin], .twisterSwatchWrapper, [id^='color_name_'], [id^='size_name_']"
        ))
          .map((el) => el.getAttribute("data-asin") || el.id || clean(el.textContent))
          .filter(Boolean)
      ).size || null;
    const brand = text("#bylineInfo") || text("tr.po-brand td:nth-child(2)") || text("#productOverview_feature_div tr:has(.po-brand) td:nth-child(2)");
    return {
      asin: asinFromUrl(finalUrl),
      title: text("#productTitle") || attr('meta[property="og:title"]', "content"),
      brand: brand.replace(/^Visit the | Store$/g, ""),
      price,
      priceNumber: numberFromText(price),
      currency: price.includes("$") ? "USD" : "",
      rating: ratingLabel,
      ratingNumber: numberFromText(ratingLabel),
      reviewCount: reviewText,
      reviewCountNumber: intFromText(reviewText),
      bsr: bsrFromText(bsrText),
      variantCount,
      coupon: text("[data-csa-c-coupon-component], .couponLabelText"),
      url: finalUrl,
      mainImage: extractMainImage(),
      sellerName: text("#sellerProfileTriggerId") || text("#merchant-info"),
      stock: text("#availability"),
      description: bullets.join(" | "),
      sourcePage: "detail",
    };
  }, finalUrl);
}

async function enrichRowsWithDetails(page, rows, context, limit, logs) {
  const enriched = [];
  logs.push({
    label: "detail_enrichment",
    status: "running",
    message: `Opening ${Math.min(limit, rows.length)} Amazon product detail pages to collect BSR and variants.`,
  });
  for (const row of rows) {
    const shouldEnrich = enriched.length < limit && row.url;
    if (!shouldEnrich) {
      enriched.push(row);
      continue;
    }
    const nav = await gotoPage(page, row.url, `amazon_detail_${enriched.length + 1}`, "");
    logs.push({
      ...nav,
      asin: row.asin || asinFromUrl(row.url),
      detailFields: "bsr,variantCount",
    });
    if (nav.status !== "ok" || nav.blocked || !nav.httpStatus || nav.httpStatus >= 400) {
      enriched.push(row);
      continue;
    }
    const detail = await parseDetail(page, nav.finalUrl);
    enriched.push({
      ...row,
      asin: row.asin || detail.asin,
      title: row.title || detail.title,
      brand: row.brand || detail.brand,
      price: detail.price || row.price,
      priceNumber: detail.priceNumber ?? row.priceNumber,
      currency: detail.currency || row.currency,
      rating: row.rating || detail.rating,
      ratingNumber: row.ratingNumber ?? detail.ratingNumber,
      reviewCount: row.reviewCount || detail.reviewCount,
      reviewCountNumber: row.reviewCountNumber ?? detail.reviewCountNumber,
      bsr: detail.bsr ?? row.bsr ?? null,
      variantCount: detail.variantCount ?? row.variantCount ?? null,
      coupon: row.coupon || detail.coupon,
      url: row.url || detail.url,
      mainImage: row.mainImage || detail.mainImage,
      sellerName: detail.sellerName,
      stock: detail.stock,
      description: detail.description,
      sourcePage: "search+detail",
    });
    await page.waitForTimeout(500);
  }
  return enriched;
}

async function main() {
  const query = argValue("query", "insulated water bottle");
  const marketplace = argValue("marketplace", "US").toUpperCase();
  const maxResults = Math.max(1, Math.min(Number(argValue("max-results", "10")) || 10, 30));
  const detailPagesArg = argValue("detail-pages", "all");
  const outFile = argValue("out", "");
  const outDir = argValue("artifacts-dir", "");
  const inputUrl = argValue("url", "");
  const detailUrlsFile = argValue("detail-urls-file", "");
  const executablePath = fs.existsSync(DEFAULT_EXECUTABLE) ? DEFAULT_EXECUTABLE : undefined;
  const contextData = { query, marketplace, maxResults };
  const detailPageLimit = detailPagesArg === "all" ? maxResults : Math.max(0, Math.min(Number(detailPagesArg) || 0, maxResults));
  const logs = [];
  const records = [];

  const browser = await chromium.launch({
    headless: true,
    executablePath,
    timeout: 20000,
  });
  const context = await browser.newContext({
    locale: marketplace === "JP" ? "ja-JP" : marketplace === "DE" ? "de-DE" : "en-US",
    timezoneId: "America/Los_Angeles",
    viewport: { width: 1440, height: 1200 },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(25000);
  await page.route("**/*", (route) => {
    const type = route.request().resourceType();
    if (["font", "media"].includes(type)) return route.abort();
    return route.continue();
  });

  let targetUrl = inputUrl;

  if (detailUrlsFile) {
    const detailUrls = JSON.parse(fs.readFileSync(detailUrlsFile, "utf8"))
      .filter(Boolean)
      .slice(0, maxResults);
    targetUrl = detailUrls[0] || "";
    for (const [index, detailUrl] of detailUrls.entries()) {
      const nav = await gotoPage(page, detailUrl, `amazon_detail_image_${index + 1}`, outDir);
      logs.push(nav);
      if (nav.status !== "ok" || nav.blocked || !nav.httpStatus || nav.httpStatus >= 400) continue;
      const detail = await parseDetail(page, nav.finalUrl);
      records.push(normalizeProduct(detail, contextData, detail.mainImage ? "success" : "partial_success"));
      await page.waitForTimeout(300);
    }
  } else {
    const isDetailInput = /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(inputUrl || query);
    targetUrl = inputUrl || (isDetailInput ? query : buildSearchUrl(query, marketplace));
    const nav = await gotoPage(page, targetUrl, isDetailInput ? "amazon_detail" : "amazon_search", outDir);
    logs.push(nav);

    if (nav.status === "ok" && !nav.blocked && nav.httpStatus && nav.httpStatus < 400) {
    if (isDetailInput) {
      const detail = await parseDetail(page, nav.finalUrl);
      const normalizedDetail = normalizeProduct(detail, contextData, detail.title ? "success" : "partial_success");
      records.push(normalizedDetail);
      const relatedQuery = searchQueryFromTitle(detail.title, query);
      const relatedUrl = buildSearchUrl(relatedQuery, marketplace);
      const relatedNav = await gotoPage(page, relatedUrl, "amazon_related_search", outDir);
      logs.push(relatedNav);
      if (relatedNav.status === "ok" && !relatedNav.blocked && relatedNav.httpStatus && relatedNav.httpStatus < 400) {
        const searchRows = await parseSearch(page, Math.max(0, maxResults - 1));
        const enrichedRows = detailPageLimit
          ? await enrichRowsWithDetails(page, searchRows, contextData, Math.min(detailPageLimit, searchRows.length), logs)
          : searchRows;
        const seen = new Set(records.map((record) => record.asin).filter(Boolean));
        for (const row of enrichedRows) {
          const normalized = normalizeProduct(row, { ...contextData, query: relatedQuery }, row.title && row.asin ? "success" : "partial_success");
          if (normalized.asin && seen.has(normalized.asin)) continue;
          if (normalized.asin) seen.add(normalized.asin);
          records.push(normalized);
          if (records.length >= maxResults) break;
        }
      }
    } else {
      const searchRows = await parseSearch(page, maxResults);
      const enrichedRows = detailPageLimit
        ? await enrichRowsWithDetails(page, searchRows, contextData, Math.min(detailPageLimit, searchRows.length), logs)
        : searchRows;
      for (const row of enrichedRows) {
        records.push(normalizeProduct(row, contextData, row.title && row.asin ? "success" : "partial_success"));
      }
    }
    }
  }

  await browser.close();
  const output = {
    exportedAt: now(),
    mockData: false,
    query,
    marketplace,
    maxResults,
    detailPageLimit,
    sourceUrl: targetUrl,
    total: records.length,
    logs,
    records,
    warnings: [
      records.length === 0 ? "No products collected. Amazon may have returned a robot check, 503, regional block, or changed DOM." : "",
      logs.some((log) => log.blocked) ? "Amazon returned a captcha/robot-check page. The collector did not bypass it." : "",
    ].filter(Boolean),
  };

  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(output, null, 2), "utf8");
  }
  console.log(JSON.stringify(output, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ status: "failed", error: error.message, stack: error.stack }, null, 2));
  process.exit(1);
});
