import { toast } from "sonner";

const SHOPIFY_API_VERSION = "2025-07";

// Shopify connection is optional.
// If the store is disconnected (or never connected), these env vars are absent.
// In that case we fall back to local demo data and we do NOT call Shopify.
const SHOPIFY_STORE_DOMAIN = import.meta.env.VITE_SHOPIFY_STORE_DOMAIN as string | undefined;
const SHOPIFY_STOREFRONT_TOKEN = import.meta.env.VITE_SHOPIFY_STOREFRONT_TOKEN as string | undefined;

const SHOPIFY_STOREFRONT_URL = SHOPIFY_STORE_DOMAIN
  ? `https://${SHOPIFY_STORE_DOMAIN}/api/${SHOPIFY_API_VERSION}/graphql.json`
  : null;

const SHOPIFY_CONNECTED = Boolean(SHOPIFY_STOREFRONT_URL && SHOPIFY_STOREFRONT_TOKEN);

// ============= DEMO DATA (no Shopify required) =============

type DemoProductNode = ShopifyProduct["node"];

function demoProductNode(partial: Partial<DemoProductNode> & Pick<DemoProductNode, "id" | "title" | "handle">): DemoProductNode {
  const currencyCode = partial.priceRange?.minVariantPrice.currencyCode ?? "GHS";
  const baseAmount = partial.priceRange?.minVariantPrice.amount ?? "299";

  const sizeValues = partial.options?.find(o => o.name.toLowerCase() === "size")?.values ?? ["M", "L", "XL", "2XL", "3XL"];
  const colorValues = partial.options?.find((o) => o.name.toLowerCase() === "color")?.values ?? ["Black"];

  const variants = partial.variants?.edges?.length
    ? partial.variants
    : {
        edges: colorValues.flatMap((color) =>
          sizeValues.map((size) => ({
            node: {
              id: `demo-variant-${partial.id}-${color.toLowerCase()}-${size}`,
              title: `${color} / ${size}`,
              price: { amount: baseAmount, currencyCode },
              availableForSale: partial.availableForSale ?? true,
              selectedOptions: [
                { name: "Color", value: color },
                { name: "Size", value: size },
              ],
            },
          }))),
      };

  const options = partial.options ?? [
    { name: "Color", values: colorValues },
    { name: "Size", values: sizeValues },
  ];

  return {
    id: partial.id,
    title: partial.title,
    description: partial.description ?? "A minimal essential built for everyday wear.",
    handle: partial.handle,
    tags: partial.tags ?? [],
    availableForSale: partial.availableForSale ?? true,
    priceRange: partial.priceRange ?? {
      minVariantPrice: { amount: baseAmount, currencyCode },
    },
    images: partial.images ?? { edges: [] },
    variants,
    options,
    collections: partial.collections,
    relatedProducts: partial.relatedProducts,
    compareAtPrice: partial.compareAtPrice,
  };
}

// Client-approved current collection. Other product assets remain preserved in the repository.
export const STOREFRONT_PRODUCT_HANDLES = ['king-jesus-tee', 'word-piece', 'purpose-life-tee'];
export const isStorefrontProduct = (handle: string) => STOREFRONT_PRODUCT_HANDLES.includes(handle);
const teeSizes = ["M", "L", "XL", "2XL", "3XL"];
const teeOptions = (colors: string[]) => [{ name: "Color", values: colors }, { name: "Size", values: teeSizes }];
const image = (url: string, altText: string) => ({ node: { url, altText } });
const DEMO_PRODUCTS: ShopifyProduct[] = [
  { node: demoProductNode({
    id: "demo-king-jesus-tee", title: "King Jesus Tee", handle: "king-jesus-tee",
    description: "King Jesus Tee with crown artwork on the back and a minimal chest print. Available in Black, in sizes M to 3XL.",
    images: { edges: [image("/products/current/king-jesus-black-back.webp", "King Jesus Tee, Black, back"), image("/products/current/king-jesus-black-front.webp", "King Jesus Tee, Black, front")] },
    options: teeOptions(["Black"]),
    priceRange: { minVariantPrice: { amount: "250", currencyCode: "GHS" } },
    compareAtPrice: { amount: "300", currencyCode: "GHS" },
  }) },
  { node: demoProductNode({
    id: "demo-word-piece", title: "WORD Piece", handle: "word-piece",
    description: "The WORD Piece features the original orange and white graphic on the back and a small chest emblem. Available in Black and White, in sizes M to 3XL.",
    images: { edges: [image("/products/current/word-black-back.webp", "WORD Piece, Black, back"), image("/products/current/word-black-front.webp", "WORD Piece, Black, front")] },
    tags: ["white-photo-pending"], options: teeOptions(["Black", "White"]),
    priceRange: { minVariantPrice: { amount: "250", currencyCode: "GHS" } },
    compareAtPrice: { amount: "300", currencyCode: "GHS" },
  }) },
  { node: demoProductNode({
    id: "demo-purpose-life-tee", title: "Purpose Tee", handle: "purpose-life-tee",
    description: "Our new drop. A white tee with the Called According to His Purpose telephone artwork on the back and Romans 8 VRS 28 on the front. Available in sizes M to 3XL.",
    images: { edges: [image("/products/current/purpose-white-back.webp", "Purpose Tee, White, back"), image("/products/current/purpose-white-front.webp", "Purpose Tee, White, front")] },
    tags: ["new"], options: teeOptions(["White"]), availableForSale: true,
    priceRange: { minVariantPrice: { amount: "250", currencyCode: "GHS" } },
    compareAtPrice: { amount: "300", currencyCode: "GHS" },
  }) },
];

type ManagedVariant = { handle: string; amount: number; compare_amount: number | null; active: boolean; color: string; size: string; available: boolean };
let managedVariants: ManagedVariant[] | null = null;
let managedAt = 0;
let managedPending: Promise<void> | null = null;
async function refreshManagedCatalog() {
  if (Date.now() - managedAt < 15000) return;
  if (!managedPending) managedPending = (async () => {
    try {
      const response = await fetch('/api/store/catalog', { cache: 'no-store' });
      if (!response.headers.get('content-type')?.includes('application/json')) return;
      const data = await response.json();
      if (!response.ok) throw new Error('Catalog unavailable');
      managedVariants = data.managed ? data.variants : null;
      managedAt = Date.now();
    } catch {
      // If a previously managed catalog fails, keep the images but stop offering stale stock.
      if (managedVariants) managedVariants = managedVariants.map(row => ({ ...row, available: false }));
    } finally { managedPending = null; }
  })();
  await managedPending;
}
function applyManaged(product: ShopifyProduct): ShopifyProduct {
  if (!managedVariants) return product;
  const rows = managedVariants.filter(row => row.handle === product.node.handle);
  if (!rows.length) return { node: { ...product.node, availableForSale: false } };
  const price = { amount: (rows[0].amount / 100).toFixed(2), currencyCode: 'GHS' };
  return { node: { ...product.node, priceRange: { minVariantPrice: price }, availableForSale: rows.some(row => row.available),
    compareAtPrice: rows[0].compare_amount ? { amount: (rows[0].compare_amount / 100).toFixed(2), currencyCode: 'GHS' } : undefined,
    variants: { edges: product.node.variants.edges.map(({ node }) => {
      const color = node.selectedOptions.find(o => o.name === 'Color')?.value;
      const size = node.selectedOptions.find(o => o.name === 'Size')?.value;
      return { node: { ...node, price, availableForSale: rows.some(row => row.color === color && row.size === size && row.available) } };
    }) },
  } };
}
export function getLocalProductByHandle(handle: string): ShopifyProduct["node"] | null {
  const product = DEMO_PRODUCTS.find(product => product.node.handle === handle);
  return product ? applyManaged(product).node : null;
}

// Mapping of collection handles to product handles
const DEMO_COLLECTION_PRODUCTS: Record<string, string[]> = {
  frontpage: DEMO_PRODUCTS.map(product => product.node.handle),
  "new-arrivals": ["purpose-life-tee"],
};

// Kept for compatibility with existing data utilities; the standalone collections routes
// now redirect to Shop, so there is no separate Collections page.
const DEMO_COLLECTIONS: ShopifyCollection[] = [
  { node: { id: "demo-collection-frontpage", title: "Shop", handle: "frontpage", description: "WEAR THE MESSAGE, Live the word.", image: { url: "/products/current/king-jesus-black-back.webp", altText: "King Jesus Tee, Black, back" } } },
];

export function demoModeEnabled() {
  return !SHOPIFY_CONNECTED;
}

export interface ShopifyProduct {
  node: {
    id: string;
    title: string;
    description: string;
    handle: string;
    tags: string[];
    priceRange: {
      minVariantPrice: {
        amount: string;
        currencyCode: string;
      };
    };
    compareAtPrice?: { amount: string; currencyCode: string };
    images: {
      edges: Array<{
        node: {
          url: string;
          altText: string | null;
        };
      }>;
    };
    variants: {
      edges: Array<{
        node: {
          id: string;
          title: string;
          price: {
            amount: string;
            currencyCode: string;
          };
          availableForSale: boolean;
          selectedOptions: Array<{
            name: string;
            value: string;
          }>;
        };
      }>;
    };
    options: Array<{
      name: string;
      values: string[];
    }>;
    availableForSale: boolean;
    collections?: {
      edges: Array<{
        node: {
          id: string;
          title: string;
          handle: string;
        };
      }>;
    };
    relatedProducts?: {
      references?: {
        edges: Array<{
          node: {
            id: string;
            title: string;
            handle: string;
            compareAtPrice?: { amount: string; currencyCode: string };
            priceRange: {
              minVariantPrice: {
                amount: string;
                currencyCode: string;
              };
            };
            images: {
              edges: Array<{
                node: {
                  url: string;
                  altText: string | null;
                };
              }>;
            };
          };
        }>;
      };
    };
  };
}

export interface ShopifyCollection {
  node: {
    id: string;
    title: string;
    handle: string;
    description: string;
    image?: {
      url: string;
      altText: string | null;
    };
  };
}

export async function storefrontApiRequest(query: string, variables: Record<string, unknown> = {}) {
  // When Shopify is disconnected, do not call Shopify at all.
  // Returning null triggers demo-mode fallbacks in our fetch helpers.
  if (!SHOPIFY_CONNECTED || !SHOPIFY_STOREFRONT_URL) {
    return null;
  }

  const response = await fetch(SHOPIFY_STOREFRONT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': SHOPIFY_STOREFRONT_TOKEN
    },
    body: JSON.stringify({ query, variables }),
  });

  if (response.status === 402) {
    // Only show this toast when Shopify is actually connected.
    toast.error("Shopify: Payment required", {
      description: "Your store needs to be upgraded to a paid plan.",
    });
    return null;
  }

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const data = await response.json();
  
  if (data.errors) {
    throw new Error(`Error calling Shopify: ${data.errors.map((e: { message: string }) => e.message).join(', ')}`);
  }

  return data;
}

// ============= LOCALIZATION QUERY =============

const LOCALIZATION_QUERY = `
  query GetLocalization {
    localization {
      availableCountries {
        isoCode
        name
        currency {
          isoCode
          name
          symbol
        }
      }
    }
  }
`;

export interface ShopifyCountry {
  isoCode: string;
  name: string;
  currency: {
    isoCode: string;
    name: string;
    symbol: string;
  };
}

export async function fetchAvailableCountries(): Promise<ShopifyCountry[]> {
  if (demoModeEnabled()) {
    return [];
  }
  const data = await storefrontApiRequest(LOCALIZATION_QUERY);
  if (!data) return [];
  return data.data.localization.availableCountries;
}

// ============= PRODUCT QUERIES WITH LOCALIZATION =============

const PRODUCTS_QUERY = `
  query GetProducts($first: Int!, $query: String, $country: CountryCode) @inContext(country: $country) {
    products(first: $first, query: $query) {
      edges {
        node {
          id
          title
          description
          handle
          tags
          availableForSale
          priceRange {
            minVariantPrice {
              amount
              currencyCode
            }
          }
          images(first: 5) {
            edges {
              node {
                url
                altText
              }
            }
          }
          variants(first: 10) {
            edges {
              node {
                id
                title
                price {
                  amount
                  currencyCode
                }
                availableForSale
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          options {
            name
            values
          }
          collections(first: 10) {
            edges {
              node {
                id
                title
                handle
              }
            }
          }
        }
      }
    }
  }
`;

const PRODUCT_BY_HANDLE_QUERY = `
  query GetProductByHandle($handle: String!, $country: CountryCode) @inContext(country: $country) {
    productByHandle(handle: $handle) {
      id
      title
      description
      handle
      availableForSale
      priceRange {
        minVariantPrice {
          amount
          currencyCode
        }
      }
      images(first: 10) {
        edges {
          node {
            url
            altText
          }
        }
      }
      variants(first: 20) {
        edges {
          node {
            id
            title
            price {
              amount
              currencyCode
            }
            availableForSale
            selectedOptions {
              name
              value
            }
          }
        }
      }
      options {
        name
        values
      }
      relatedProducts: metafield(namespace: "custom", key: "related_products") {
        references(first: 10) {
          edges {
            node {
              ... on Product {
                id
                title
                handle
                priceRange {
                  minVariantPrice {
                    amount
                    currencyCode
                  }
                }
                images(first: 1) {
                  edges {
                    node {
                      url
                      altText
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

const COLLECTIONS_QUERY = `
  query GetCollections($first: Int!) {
    collections(first: $first) {
      edges {
        node {
          id
          title
          handle
          description
          image {
            url
            altText
          }
        }
      }
    }
  }
`;

const COLLECTION_BY_HANDLE_QUERY = `
  query GetCollectionByHandle($handle: String!, $first: Int!, $country: CountryCode) @inContext(country: $country) {
    collectionByHandle(handle: $handle) {
      id
      title
      handle
      description
      products(first: $first) {
        edges {
          node {
            id
            title
            description
            handle
            tags
            availableForSale
            priceRange {
              minVariantPrice {
                amount
                currencyCode
              }
            }
            images(first: 5) {
              edges {
                node {
                  url
                  altText
                }
              }
            }
            variants(first: 10) {
              edges {
                node {
                  id
                  title
                  price {
                    amount
                    currencyCode
                  }
                  availableForSale
                  selectedOptions {
                    name
                    value
                  }
                }
              }
            }
            options {
              name
              values
            }
          }
        }
      }
    }
  }
`;

const SEARCH_PRODUCTS_QUERY = `
  query SearchProducts($query: String!, $first: Int!, $country: CountryCode) @inContext(country: $country) {
    products(first: $first, query: $query) {
      edges {
        node {
          id
          title
          description
          handle
          tags
          availableForSale
          priceRange {
            minVariantPrice {
              amount
              currencyCode
            }
          }
          images(first: 2) {
            edges {
              node {
                url
                altText
              }
            }
          }
          variants(first: 5) {
            edges {
              node {
                id
                title
                price {
                  amount
                  currencyCode
                }
                availableForSale
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          options {
            name
            values
          }
        }
      }
    }
  }
`;

// Helper to get current country code for API requests
let currentCountryCode: string | null = null;

export function setCurrentCountry(countryCode: string | null) {
  currentCountryCode = countryCode;
}

export function getCurrentCountry(): string | null {
  return currentCountryCode;
}

export async function fetchProducts(first: number = 20, query?: string, country?: string): Promise<ShopifyProduct[]> {
  if (demoModeEnabled()) {
    await refreshManagedCatalog();
    const q = query?.toLowerCase().trim();
    const filtered = q
      ? DEMO_PRODUCTS.filter((p) =>
          [p.node.title, p.node.description, ...(p.node.tags ?? [])].some((v) => v.toLowerCase().includes(q)),
        )
      : DEMO_PRODUCTS;
    return filtered.slice(0, first).map(applyManaged);
  }
  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(PRODUCTS_QUERY, { first, query, country: countryCode });
  if (!data) return [];
  return data.data.products.edges.filter((product: ShopifyProduct) => isStorefrontProduct(product.node.handle));
}

export async function fetchProductByHandle(handle: string, country?: string): Promise<ShopifyProduct['node'] | null> {
  if (!isStorefrontProduct(handle)) return null;
  if (demoModeEnabled()) {
    await refreshManagedCatalog();
    return getLocalProductByHandle(handle);
  }
  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(PRODUCT_BY_HANDLE_QUERY, { handle, country: countryCode });
  if (!data) return null;
  return data.data.productByHandle;
}

export async function fetchCollections(first: number = 10): Promise<ShopifyCollection[]> {
  if (demoModeEnabled()) {
    return DEMO_COLLECTIONS.slice(0, first);
  }
  const data = await storefrontApiRequest(COLLECTIONS_QUERY, { first });
  if (!data) return [];
  return data.data.collections.edges;
}

export async function fetchCollectionByHandle(handle: string, first: number = 50, country?: string): Promise<{ collection: ShopifyCollection['node']; products: ShopifyProduct[] } | null> {
  if (demoModeEnabled()) {
    await refreshManagedCatalog();
    const collection = DEMO_COLLECTIONS.find((c) => c.node.handle === handle)?.node;
    if (!collection) return null;
    
    // Filter products based on collection mapping
    const productHandles = DEMO_COLLECTION_PRODUCTS[handle] ?? [];
    const products = DEMO_PRODUCTS.filter((p) => productHandles.includes(p.node.handle)).slice(0, first);
    
    return {
      collection,
      products: products.map(applyManaged),
    };
  }
  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(COLLECTION_BY_HANDLE_QUERY, { handle, first, country: countryCode });
  if (!data || !data.data.collectionByHandle) return null;
  return {
    collection: data.data.collectionByHandle,
    products: data.data.collectionByHandle.products.edges.filter((product: ShopifyProduct) => isStorefrontProduct(product.node.handle))
  };
}

export async function searchProducts(query: string, first: number = 20, country?: string): Promise<ShopifyProduct[]> {
  if (demoModeEnabled()) {
    await refreshManagedCatalog();
    const q = query.toLowerCase().trim();
    return DEMO_PRODUCTS.filter((p) =>
      [p.node.title, p.node.description, ...(p.node.tags ?? [])].some((v) => v.toLowerCase().includes(q)),
    ).slice(0, first).map(applyManaged);
  }
  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(SEARCH_PRODUCTS_QUERY, { query: `title:*${query}*`, first, country: countryCode });
  if (!data) return [];
  return data.data.products.edges.filter((product: ShopifyProduct) => isStorefrontProduct(product.node.handle));
}

export async function fetchProductsByTag(tag: string, first: number = 50, country?: string): Promise<ShopifyProduct[]> {
  if (demoModeEnabled()) {
    await refreshManagedCatalog();
    const t = tag.toLowerCase().trim();
    return DEMO_PRODUCTS.filter((p) => (p.node.tags ?? []).some((x) => x.toLowerCase() === t)).slice(0, first).map(applyManaged);
  }
  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(SEARCH_PRODUCTS_QUERY, { query: `tag:${tag}`, first, country: countryCode });
  if (!data) return [];
  return data.data.products.edges.filter((product: ShopifyProduct) => isStorefrontProduct(product.node.handle));
}

const CART_CREATE_MUTATION = `
  mutation cartCreate($input: CartInput!, $country: CountryCode) @inContext(country: $country) {
    cartCreate(input: $input) {
      cart {
        id
        checkoutUrl
        totalQuantity
        cost {
          totalAmount {
            amount
            currencyCode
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

export async function createCheckout(items: Array<{ variantId: string; quantity: number }>, country?: string): Promise<string | null> {
  // In demo mode (no Shopify connected), checkout isn't available.
  if (demoModeEnabled()) {
    return null;
  }
  const lines = items.map(item => ({
    quantity: item.quantity,
    merchandiseId: item.variantId,
  }));

  const countryCode = country || currentCountryCode;
  const data = await storefrontApiRequest(CART_CREATE_MUTATION, {
    input: { lines },
    country: countryCode,
  });

  if (!data) return null;

  if (data.data.cartCreate.userErrors.length > 0) {
    throw new Error(`Cart creation failed: ${data.data.cartCreate.userErrors.map((e: { message: string }) => e.message).join(', ')}`);
  }

  const cart = data.data.cartCreate.cart;
  
  if (!cart.checkoutUrl) {
    throw new Error('No checkout URL returned from Shopify');
  }

  const url = new URL(cart.checkoutUrl);
  url.searchParams.set('channel', 'online_store');
  return url.toString();
}

export function formatPrice(amount: string, currencyCode: string, locale?: string): string {
  return new Intl.NumberFormat(locale || 'en-US', {
    style: 'currency',
    currency: currencyCode,
  }).format(parseFloat(amount));
}

// ============= CUSTOMER AUTHENTICATION =============

const CUSTOMER_CREATE_MUTATION = `
  mutation customerCreate($input: CustomerCreateInput!) {
    customerCreate(input: $input) {
      customer {
        id
        email
        firstName
        lastName
      }
      customerUserErrors {
        code
        field
        message
      }
    }
  }
`;

const CUSTOMER_ACCESS_TOKEN_CREATE_MUTATION = `
  mutation customerAccessTokenCreate($input: CustomerAccessTokenCreateInput!) {
    customerAccessTokenCreate(input: $input) {
      customerAccessToken {
        accessToken
        expiresAt
      }
      customerUserErrors {
        code
        field
        message
      }
    }
  }
`;

const CUSTOMER_ACCESS_TOKEN_DELETE_MUTATION = `
  mutation customerAccessTokenDelete($customerAccessToken: String!) {
    customerAccessTokenDelete(customerAccessToken: $customerAccessToken) {
      deletedAccessToken
      deletedCustomerAccessTokenId
      userErrors {
        field
        message
      }
    }
  }
`;

const CUSTOMER_QUERY = `
  query getCustomer($customerAccessToken: String!) {
    customer(customerAccessToken: $customerAccessToken) {
      id
      firstName
      lastName
      email
      phone
      acceptsMarketing
      defaultAddress {
        id
        address1
        address2
        city
        province
        country
        zip
      }
      orders(first: 10, sortKey: PROCESSED_AT, reverse: true) {
        edges {
          node {
            id
            orderNumber
            processedAt
            financialStatus
            fulfillmentStatus
            totalPrice {
              amount
              currencyCode
            }
            lineItems(first: 5) {
              edges {
                node {
                  title
                  quantity
                  variant {
                    image {
                      url
                      altText
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

const CUSTOMER_RECOVER_MUTATION = `
  mutation customerRecover($email: String!) {
    customerRecover(email: $email) {
      customerUserErrors {
        code
        field
        message
      }
    }
  }
`;

export interface CustomerCreateInput {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  acceptsMarketing?: boolean;
}

export interface CustomerLoginInput {
  email: string;
  password: string;
}

export async function createCustomer(input: CustomerCreateInput): Promise<{ success: boolean; error?: string }> {
  if (demoModeEnabled()) {
    return { success: false, error: 'Shopify is not connected.' };
  }
  const data = await storefrontApiRequest(CUSTOMER_CREATE_MUTATION, { input });
  
  if (!data) return { success: false, error: 'Failed to connect to Shopify' };
  
  const errors = data.data.customerCreate.customerUserErrors;
  if (errors.length > 0) {
    return { success: false, error: errors.map((e: { message: string }) => e.message).join(', ') };
  }
  
  return { success: true };
}

export async function loginCustomer(input: CustomerLoginInput): Promise<{ 
  success: boolean; 
  accessToken?: string; 
  expiresAt?: string;
  error?: string 
}> {
  if (demoModeEnabled()) {
    return { success: false, error: 'Shopify is not connected.' };
  }
  const data = await storefrontApiRequest(CUSTOMER_ACCESS_TOKEN_CREATE_MUTATION, { input });
  
  if (!data) return { success: false, error: 'Failed to connect to Shopify' };
  
  const errors = data.data.customerAccessTokenCreate.customerUserErrors;
  if (errors.length > 0) {
    return { success: false, error: errors.map((e: { message: string }) => e.message).join(', ') };
  }
  
  const token = data.data.customerAccessTokenCreate.customerAccessToken;
  return { 
    success: true, 
    accessToken: token.accessToken,
    expiresAt: token.expiresAt
  };
}

export async function logoutCustomer(accessToken: string): Promise<boolean> {
  if (demoModeEnabled()) {
    return false;
  }
  const data = await storefrontApiRequest(CUSTOMER_ACCESS_TOKEN_DELETE_MUTATION, { 
    customerAccessToken: accessToken 
  });
  
  return !!data;
}

export async function getCustomer(accessToken: string): Promise<{
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  acceptsMarketing: boolean;
  defaultAddress: {
    id: string;
    address1: string | null;
    address2: string | null;
    city: string | null;
    province: string | null;
    country: string | null;
    zip: string | null;
  } | null;
  orders: {
    edges: Array<{
      node: {
        id: string;
        orderNumber: number;
        processedAt: string;
        financialStatus: string;
        fulfillmentStatus: string;
        totalPrice: {
          amount: string;
          currencyCode: string;
        };
        lineItems: {
          edges: Array<{
            node: {
              title: string;
              quantity: number;
              variant: {
                image: {
                  url: string;
                  altText: string | null;
                } | null;
              } | null;
            };
          }>;
        };
      };
    }>;
  };
} | null> {
  if (demoModeEnabled()) {
    return null;
  }
  const data = await storefrontApiRequest(CUSTOMER_QUERY, { customerAccessToken: accessToken });
  
  if (!data || !data.data.customer) return null;
  
  return data.data.customer;
}

export async function recoverCustomerPassword(email: string): Promise<{ success: boolean; error?: string }> {
  if (demoModeEnabled()) {
    return { success: false, error: 'Shopify is not connected.' };
  }
  const data = await storefrontApiRequest(CUSTOMER_RECOVER_MUTATION, { email });
  
  if (!data) return { success: false, error: 'Failed to connect to Shopify' };
  
  const errors = data.data.customerRecover.customerUserErrors;
  if (errors.length > 0) {
    return { success: false, error: errors.map((e: { message: string }) => e.message).join(', ') };
  }
  
  return { success: true };
}
