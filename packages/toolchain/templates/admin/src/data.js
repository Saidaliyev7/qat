// Sample orders, as a backend would answer (here, in memory on the server). Replace `orders()` with
// a call to your API: the page receives what it returns through its route's load, and cancelling and
// notes are the browser's from there.

/** @typedef {'New' | 'On the way' | 'Delivered' | 'Failed' | 'Cancelled'} Status */
/** @typedef {{ id: string, name: string, phone: string, placed: string, status: Status, total: number, courier: string, address: string }} Order */

/** @type {Order[]} */
const ORDERS = [
  { id: '1048', name: 'Ada Lovelace', phone: '+1 555 0142', placed: '2026-10-23T09:41', status: 'Delivered', total: 84, courier: 'Courier A', address: '12 Market Street' },
  { id: '1047', name: 'Alan Turing', phone: '+1 555 0177', placed: '2026-10-23T09:12', status: 'On the way', total: 212.5, courier: 'Courier A', address: '3 Station Road' },
  { id: '1046', name: 'Grace Hopper', phone: '+1 555 0108', placed: '2026-10-22T18:03', status: 'Failed', total: 19.9, courier: 'Courier B', address: '41 Harbour Lane' },
  { id: '1045', name: 'Edsger Dijkstra', phone: '+1 555 0193', placed: '2026-10-22T17:47', status: 'New', total: 47.3, courier: 'Courier A', address: '77 Mill Road' },
  { id: '1044', name: 'Barbara Liskov', phone: '+1 555 0121', placed: '2026-10-22T15:20', status: 'Delivered', total: 132, courier: 'Courier A', address: '18 Park Avenue' },
  { id: '1043', name: 'Donald Knuth', phone: '+1 555 0165', placed: '2026-10-22T11:05', status: 'Delivered', total: 9.6, courier: 'Courier B', address: '9 Bridge Street' },
  { id: '1042', name: 'Margaret Hamilton', phone: '+1 555 0130', placed: '2026-10-21T19:58', status: 'On the way', total: 58.4, courier: 'Courier A', address: '30 Hill Road' },
  { id: '1041', name: 'Ken Thompson', phone: '+1 555 0159', placed: '2026-10-21T14:30', status: 'Delivered', total: 310, courier: 'Courier B', address: '5 Garden Close' },
]

/** every order, newest first (a copy: the page owns what it changes) */
export const orders = async () => ORDERS.map((o) => ({ ...o }))
