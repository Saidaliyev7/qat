// The app's data, generated (the same on the server and in the browser): orders with their
// prices, a 100,000-entry event log, and the archive.
const NAMES = ['Ada', 'Grace', 'Alan', 'Edsger', 'Barbara', 'Donald', 'Leslie', 'Margaret']
const STATUS = ['New', 'Packed', 'On the way', 'Delivered']

/** the open orders */
export const orders = () => Array.from({ length: 24 }, (_, i) => ({ id: String(10482 - i), customer: NAMES[i % NAMES.length], total: ((i * 37) % 400) + 20, status: STATUS[i % STATUS.length] }))
/** a week of sales, a row per order line (the report sums it) */
export const sales = () => Array.from({ length: 10_000 }, (_, i) => ({ id: i, day: i % 7, price: ((i * 13) % 90) + 10, qty: 1 + (i % 3) }))
/** the event log: 100,000 lines */
export const log = () => Array.from({ length: 100_000 }, (_, i) => ({ id: i, at: `2026-11-01 ${String(8 + ((i / 3600) | 0) % 12).padStart(2, '0')}:${String(((i / 60) | 0) % 60).padStart(2, '0')}`, text: `order ${10482 - (i % 24)} ${STATUS[i % 4].toLowerCase()}` }))
/** last year's orders: kept, rarely read */
export const archived = () => Array.from({ length: 2_000 }, (_, i) => ({ id: String(9000 - i), customer: NAMES[i % NAMES.length], total: (i * 7) % 300 }))
