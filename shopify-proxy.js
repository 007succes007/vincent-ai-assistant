
import crypto from "node:crypto";

// ==========================================
// VINCENT AI — SHOPIFY APP PROXY SECURITY
// ==========================================

const MAX_TIMESTAMP_AGE = 300;

const RATE_WINDOW = 60_000;
const MAX_SHOP_REQUESTS = 60;
const MAX_CUSTOMER_REQUESTS = 10;
const MAX_CONCURRENT = 4;

const rateBuckets = new Map();

let activeRequests = 0;

// ==========================================
// VALIDATION DE LA SIGNATURE SHOPIFY
// ==========================================

export function verifyShopifyProxy(req, res, next) {

  const secret = process.env.SHOPIFY_APP_SECRET;

  const allowedShop =
    process.env.SHOPIFY_ALLOWED_SHOP;

  if (!secret || !allowedShop) {

    return res.status(503).json({
      error: "Service unavailable"
    });

  }

  try {

    const url = new URL(
      req.originalUrl,
      "https://proxy.local"
    );

    const params = url.searchParams;

    const signatures =
      params.getAll("signature");

    if (signatures.length !== 1) {

      return res.status(401).json({
        error: "Invalid signature"
      });

    }

    const signature = signatures[0];

    if (!/^[a-f0-9]{64}$/i.test(signature)) {

      return res.status(401).json({
        error: "Invalid signature"
      });

    }

    params.delete("signature");

    const grouped = new Map();

    for (const [key, value] of params) {

      if (!grouped.has(key)) {
        grouped.set(key, []);
      }

      grouped.get(key).push(value);

    }

    const message = [...grouped.entries()]
      .map(([key, values]) =>
        `${key}=${values.join(",")}`
      )
      .sort()
      .join("");

    const expected = crypto
      .createHmac("sha256", secret)
      .update(message)
      .digest("hex");

    const valid = crypto.timingSafeEqual(
      Buffer.from(signature, "hex"),
      Buffer.from(expected, "hex")
    );

    if (!valid) {

      return res.status(401).json({
        error: "Unauthorized request"
      });

    }

    // Vérification de la boutique et des
    // paramètres d'identité signés.

    for (const key of [
      "shop",
      "timestamp",
      "logged_in_customer_id"
    ]) {

      if (params.getAll(key).length > 1) {

        return res.status(401).json({
          error: "Invalid proxy parameters"
        });

      }

    }

    const shop = params.get("shop");

    if (shop !== allowedShop) {

      return res.status(403).json({
        error: "Shop not authorized"
      });

    }

    // Vérification de la fraîcheur
    // de la requête signée.

    const rawTimestamp = params.get("timestamp");

    const timestamp = Number(rawTimestamp);

    const now = Math.floor(Date.now() / 1000);

    if (
      !rawTimestamp ||
      !Number.isSafeInteger(timestamp) ||
      Math.abs(now - timestamp) > MAX_TIMESTAMP_AGE
    ) {

      return res.status(401).json({
        error: "Expired request"
      });

    }

    const customerId =
      params.get("logged_in_customer_id") || null;

    if (customerId && !/^\d+$/.test(customerId)) {

      return res.status(401).json({
        error: "Invalid customer identity"
      });

    }

    req.vincentProxy = {
      shop,
      customerId
    };

    res.setHeader(
      "Cache-Control",
      "no-store, private"
    );

    next();

  } catch {

    return res.status(401).json({
      error: "Invalid proxy request"
    });

  }

}

// ==========================================
// LIMITATION DES REQUÊTES
// ==========================================

function consumeRequest(key, limit) {

  const now = Date.now();

  let bucket = rateBuckets.get(key);

  if (!bucket || bucket.expiresAt <= now) {

    bucket = {
      count: 0,
      expiresAt: now + RATE_WINDOW
    };

    rateBuckets.set(key, bucket);

  }

  if (bucket.count >= limit) {
    return false;
  }

  bucket.count++;

  return true;

}

export function limitProxyRequests(req, res, next) {

  const proxy = req.vincentProxy;

  if (!proxy) {

    return res.status(401).json({
      error: "Unauthorized request"
    });

  }

  if (activeRequests >= MAX_CONCURRENT) {

    res.setHeader("Retry-After", "10");

    return res.status(429).json({
      error: "Service busy"
    });

  }

  if (
    !consumeRequest(
      `shop:${proxy.shop}`,
      MAX_SHOP_REQUESTS
    )
  ) {

    res.setHeader("Retry-After", "60");

    return res.status(429).json({
      error: "Too many requests"
    });

  }

  if (
    proxy.customerId &&
    !consumeRequest(
      `customer:${proxy.shop}:${proxy.customerId}`,
      MAX_CUSTOMER_REQUESTS
    )
  ) {

    res.setHeader("Retry-After", "60");

    return res.status(429).json({
      error: "Too many requests"
    });

  }

  activeRequests++;

  let released = false;

  function release() {

    if (released) return;

    released = true;

    activeRequests = Math.max(
      0,
      activeRequests - 1
    );

  }

  res.once("finish", release);
  res.once("close", release);

  next();

}

// ==========================================
// NETTOYAGE AUTOMATIQUE
// ==========================================

const cleanup = setInterval(() => {

  const now = Date.now();

  for (const [key, bucket] of rateBuckets) {

    if (bucket.expiresAt <= now) {

      rateBuckets.delete(key);

    }

  }

}, RATE_WINDOW);

cleanup.unref();
