// What the browser asks the backend: an order's status changed. The answer is the order's new state;
// here it comes after a moment, as a network's would. A rejection is a status the backend refused.
/** @param {string} id @param {import('./data.js').Status} status */
export const setStatus = (id, status) => new Promise((ok) => setTimeout(() => ok({ status }), 120))
