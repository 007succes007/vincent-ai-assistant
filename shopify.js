import "dotenv/config";

const SHOPIFY_STORE = process.env.SHOPIFY_STORE;
const SHOPIFY_TOKEN = process.env.SHOPIFY_STOREFRONT_TOKEN;
const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-10";

// ==========================================
// CONNEXION SHOPIFY GRAPHQL
// ==========================================

export async function shopifyQuery(query, variables = {}) {
  if (!SHOPIFY_STORE || !SHOPIFY_TOKEN) {
    throw new Error("Configuration Shopify manquante");
  }

  const domain = SHOPIFY_STORE
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");

  const response = await fetch(
    `https://${domain}/api/${API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": SHOPIFY_TOKEN
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!response.ok) {
    throw new Error(`Shopify HTTP ${response.status}`);
  }

  const result = await response.json();

  if (result.errors?.length) {
    throw new Error(
      result.errors.map(error => error.message).join("; ")
    );
  }

  return result.data;
}

// ==========================================
// INFORMATIONS PRODUITS
// ==========================================

const PRODUCT_FIELDS = `
  id
  title
  handle
  description
  productType
  vendor
  availableForSale
  onlineStoreUrl
  styleNumber: metafield(namespace: "custom", key: "style_number") {
    value
  }

  matchingStyles: metafield(namespace: "custom", key: "matching_styles") {
    value
  }

  pattern: metafield(namespace: "custom", key: "google_pattern") {
    value
  }

  primaryColor: metafield(namespace: "custom", key: "visual_primary_color") {
    value
  }

  aiOccasions: metafield(namespace: "custom", key: "ai_occasions") {
    value
  }

  aiStyle: metafield(namespace: "custom", key: "ai_style") {
    value
  }

  texture: metafield(namespace: "custom", key: "visual_texture") {
    value
  }

  fabricTechnologies: metafield(namespace: "custom", key: "fabric_technologies") {
    value
  }

  visualFeatures: metafield(namespace: "custom", key: "visual_features") {
    value
  }
  featuredImage {
    url
    altText
  }

  images(first: 3) {
    nodes {
      url
      altText
    }
  }

  priceRange {
    minVariantPrice {
      amount
      currencyCode
    }
    maxVariantPrice {
      amount
      currencyCode
    }
  }

  variants(first: 100) {
    nodes {
      id
      title
      sku
      availableForSale

      selectedOptions {
        name
        value
      }

      price {
        amount
        currencyCode
      }

      compareAtPrice {
        amount
        currencyCode
      }

      image {
        url
      }
    }

    pageInfo {
      hasNextPage
    }
  }
`;

// ==========================================
// FORMATAGE POUR VINCENT
// ==========================================
function parseList(value) {
  if (!value) return [];

  try {
    const parsed = JSON.parse(value);

    return Array.isArray(parsed)
      ? parsed.filter(item => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}
function formatProduct(product) {
  if (!product) return null;

  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    description: product.description,
    type: product.productType,
        styling: {
      styleNumber: product.styleNumber?.value || null,
      matchingStyles: parseList(product.matchingStyles?.value),
      pattern: product.pattern?.value || null,
      primaryColor: product.primaryColor?.value || null,
      occasions: parseList(product.aiOccasions?.value),
      styles: parseList(product.aiStyle?.value),
      texture: product.texture?.value || null,
      fabricTechnologies: parseList(product.fabricTechnologies?.value),
      visualFeatures: parseList(product.visualFeatures?.value)
    },
    brand: product.vendor,
    available: product.availableForSale,
    url: product.onlineStoreUrl,
    image: product.featuredImage?.url || null,
    images: (product.images?.nodes || [])
      .filter(image => image.url)
      .map(image => ({ url: image.url, altText: image.altText || null }))
      .slice(0, 3),

    minPrice: Number(
      product.priceRange.minVariantPrice.amount
    ),

    maxPrice: Number(
      product.priceRange.maxVariantPrice.amount
    ),

    currency:
      product.priceRange.minVariantPrice.currencyCode,

    variants: product.variants.nodes.map(variant => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku,
      available: variant.availableForSale,
      price: Number(variant.price.amount),

      compareAtPrice: variant.compareAtPrice
        ? Number(variant.compareAtPrice.amount)
        : null,

      currency: variant.price.currencyCode,
      options: variant.selectedOptions,
      image: variant.image?.url || null
    })),

    hasMoreVariants:
      product.variants.pageInfo.hasNextPage
  };
}

// ==========================================
// RECHERCHE DE PRODUITS
// ==========================================

export async function searchProducts(
  searchTerm,
  limit = 8,
  language = "FR"
) {
  const term = String(searchTerm || "").trim();

  if (!term) return [];

  const query = `
    query SearchProducts(
      $term: String!
      $limit: Int!
      $language: LanguageCode!
    ) @inContext(country: CA, language: $language) {

      search(
        query: $term
        first: $limit
        types: [PRODUCT]
        unavailableProducts: HIDE
      ) {
        nodes {
          ... on Product {
            ${PRODUCT_FIELDS}
          }
        }
      }
    }
  `;

  const data = await shopifyQuery(query, {
    term: term.slice(0, 200),
    limit: Math.min(
      Math.max(Math.floor(Number(limit) || 8), 1),
      20
    ),
    language: language === "EN" ? "EN" : "FR"
  });

  return data.search.nodes
    .filter(product =>
      product.availableForSale &&
      product.onlineStoreUrl
    )
    .map(formatProduct);
}

// ==========================================
// FICHE PRODUIT PAR HANDLE
// ==========================================

export async function getProduct(
  handle,
  language = "FR"
) {
  const query = `
    query GetProduct(
      $handle: String!
      $language: LanguageCode!
    ) @inContext(country: CA, language: $language) {

      product(handle: $handle) {
        ${PRODUCT_FIELDS}
      }
    }
  `;

  const data = await shopifyQuery(query, {
    handle: String(handle),
    language: language === "EN" ? "EN" : "FR"
  });

  return formatProduct(data.product);
}

// ==========================================
// PRODUITS PAR COLLECTION
// ==========================================

export async function getCollectionProducts(
  handle,
  limit = 12,
  language = "FR"
) {
  const query = `
    query GetCollection(
      $handle: String!
      $limit: Int!
      $language: LanguageCode!
    ) @inContext(country: CA, language: $language) {

      collection(handle: $handle) {
        title

        products(first: $limit) {
          nodes {
            ${PRODUCT_FIELDS}
          }
        }
      }
    }
  `;

  const data = await shopifyQuery(query, {
    handle: String(handle),
    limit: Math.min(
      Math.max(Math.floor(Number(limit) || 12), 1),
      30
    ),
    language: language === "EN" ? "EN" : "FR"
  });

  if (!data.collection) return [];

  return data.collection.products.nodes
    .filter(product =>
      product.availableForSale &&
      product.onlineStoreUrl
    )
    .map(formatProduct);
}

// ==========================================
// TEST DE CONNEXION
// ==========================================

export async function testShopifyConnection() {
  const query = `
    query {
      shop {
        name
        primaryDomain {
          url
        }
      }
    }
  `;

  const data = await shopifyQuery(query);

  return {
    connected: true,
    shop: data.shop.name,
    url: data.shop.primaryDomain.url
  };
}
// ==========================================
// CALCUL DU PANIER ET DES PROMOTIONS
// ==========================================

export async function calculateCart(
  items,
  language = "FR"
) {
  if (!Array.isArray(items) || !items.length || items.length > 20) {
    throw new Error("Panier invalide");
  }

  const lines = items.map(item => {
    const id = String(item.variantId || "");
    const quantity = Number(item.quantity ?? 1);

    if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(id)) {
      throw new Error("Variante invalide");
    }

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw new Error("Quantité invalide");
    }

    return {
      merchandiseId: id,
      quantity
    };
  });

  const query = `
    mutation CalculateCart(
      $input: CartInput!
      $language: LanguageCode!
    ) @inContext(country: CA, language: $language) {
      cartCreate(input: $input) {
        cart {
          id
          checkoutUrl
          totalQuantity

          cost {
            subtotalAmount {
              amount
              currencyCode
            }
            totalAmount {
              amount
              currencyCode
            }
          }

          lines(first: 50) {
            nodes {
              quantity

              merchandise {
                ... on ProductVariant {
                  id
                  title
                  availableForSale

                  price {
                    amount
                    currencyCode
                  }

                  product {
                    id
                    title
                    handle
                    onlineStoreUrl
                  }
                }
              }

              cost {
                subtotalAmount {
                  amount
                }
                totalAmount {
                  amount
                }
              }

              discountAllocations {
                discountedAmount {
                  amount
                }
              }
            }
          }
        }

        userErrors {
          field
          message
        }
      }
    }
  `;

  const data = await shopifyQuery(query, {
    language: language === "EN" ? "EN" : "FR",
    input: {
      buyerIdentity: {
        countryCode: "CA"
      },
      lines
    }
  });

  const result = data.cartCreate;

  if (result.userErrors?.length) {
    throw new Error(
      result.userErrors
        .map(error => error.message)
        .join("; ")
    );
  }

  if (!result.cart) {
    throw new Error("Panier Shopify indisponible");
  }

  const cart = result.cart;

  const requested = new Map();
  const received = new Map();

  for (const line of lines) {
    requested.set(
      line.merchandiseId,
      (requested.get(line.merchandiseId) || 0) + line.quantity
    );
  }

  for (const line of cart.lines.nodes) {
    const variant = line.merchandise;

    if (!variant.availableForSale) {
      throw new Error("Article indisponible");
    }

    received.set(
      variant.id,
      (received.get(variant.id) || 0) + line.quantity
    );
  }

  if (
    requested.size !== received.size ||
    [...requested].some(
      ([id, qty]) => received.get(id) !== qty
    )
  ) {
    throw new Error("Disponibilité du panier modifiée");
  }

  const products = cart.lines.nodes.map(line => {
    const variant = line.merchandise;

    return {
      variantId: variant.id,
      productId: variant.product.id,
      title: variant.product.title,
      variant: variant.title,
      quantity: line.quantity,
      regularPrice: Number(variant.price.amount),
      finalLinePrice: Number(
        line.cost.totalAmount.amount
      ),
      url: variant.product.onlineStoreUrl
    };
  });

  const regularTotal = products.reduce(
    (sum, item) =>
      sum + Math.round(item.regularPrice * 100) * item.quantity,
    0
  ) / 100;

  const subtotal = Number(
    cart.cost.subtotalAmount.amount
  );

  return {
    success: true,
    cartId: cart.id,
    checkoutUrl: cart.checkoutUrl,
    currency: cart.cost.totalAmount.currencyCode,
    quantity: cart.totalQuantity,
    regularTotal,
    savings: Math.round(
      (regularTotal - subtotal) * 100
    ) / 100,
    subtotal,
    total: Number(cart.cost.totalAmount.amount),
    products
  };
}
