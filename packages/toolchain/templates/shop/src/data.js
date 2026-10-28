// Sample products, as a backend would answer (here, in memory). Replace each function with a call to
// your API: the routes' loads pass what they return to the pages as `data`.

/** @typedef {{ id: string, name: string, price: number, blurb: string }} Product */

/** @type {Product[]} */
const PRODUCTS = [
  { id: 'kettle', name: 'Kettle', price: 40, blurb: 'Boils a litre in two minutes, quietly.' },
  { id: 'teapot', name: 'Teapot', price: 25, blurb: 'Six cups, cast iron, keeps it warm.' },
  { id: 'lamp', name: 'Lamp', price: 60, blurb: 'Warm light for long evenings.' },
  { id: 'chair', name: 'Chair', price: 120, blurb: 'Oak and wool. Sit well.' },
  { id: 'notebook', name: 'Notebook', price: 8, blurb: 'Dotted, 120 pages, lies flat.' },
  { id: 'mug', name: 'Mug', price: 12, blurb: 'Stoneware, 350 ml.' },
]

export const api = {
  /** the home page's picks */
  featured: async () => PRODUCTS.slice(0, 3),
  products: async () => PRODUCTS,
  product: async (/** @type {string} */ id) => PRODUCTS.find((p) => p.id === id) ?? null,
  /** places an order: here, a made-up number */
  order: async (/** @type {{ email: string, name: string }} */ who, /** @type {number} */ items) => ({ id: 'A' + Math.round(Math.random() * 1e6), email: who.email, items }),
}

/** a price as the page shows it */
export const money = (/** @type {number} */ n) => `$${n.toFixed(2)}`
