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

  featuredImage {
    url
    altText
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

function formatProduct(product) {
  if (!product) return null;

  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    description: product.description,
    type: product.productType,
    brand: product.vendor,
    available: product.availableForSale,
    url: product.onlineStoreUrl,
    image: product.featuredImage?.url || null,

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
