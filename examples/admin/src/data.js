// The orders, as a backend would answer (here, in memory on the server). The page receives them
// through its route's load; cancelling and notes are the browser's from there.

/** @typedef {'New' | 'On the way' | 'Delivered' | 'Failed' | 'Cancelled'} Status */
/** @typedef {{ id: string, name: string, phone: string, placed: string, status: Status, total: number, courier: string, address: string }} Order */

/** @type {Order[]} */
const ORDERS = [
  { id: '10482', name: 'Leyla Məmmədova', phone: '+994 50 412 33 21', placed: '2026-10-23T09:41', status: 'Delivered', total: 84, courier: 'Azərpoçt', address: 'Nizami küç. 12, mənzil 4, Bakı' },
  { id: '10481', name: 'Rəşad Əliyev', phone: '+994 55 207 18 44', placed: '2026-10-23T09:12', status: 'On the way', total: 212.5, courier: 'Azərpoçt', address: 'Füzuli küç. 3, Bakı' },
  { id: '10480', name: 'Nigar Hüseynova', phone: '+994 70 318 90 02', placed: '2026-10-22T18:03', status: 'Failed', total: 19.9, courier: 'AzərExpress', address: 'Atatürk pr. 41, Gəncə' },
  { id: '10479', name: 'Orxan Qasımov', phone: '+994 51 644 12 75', placed: '2026-10-22T17:47', status: 'New', total: 47.3, courier: 'Azərpoçt', address: 'Səməd Vurğun küç. 77, Sumqayıt' },
  { id: '10478', name: 'Aysel Rzayeva', phone: '+994 50 911 40 63', placed: '2026-10-22T15:20', status: 'Delivered', total: 132, courier: 'Azərpoçt', address: 'İnşaatçılar pr. 18, Bakı' },
  { id: '10477', name: 'Elçin Nəbiyev', phone: '+994 77 120 55 98', placed: '2026-10-22T11:05', status: 'Delivered', total: 9.6, courier: 'AzərExpress', address: 'Heydər Əliyev pr. 9, Bakı' },
  { id: '10476', name: 'Günel Abbasova', phone: '+994 55 731 26 10', placed: '2026-10-21T19:58', status: 'On the way', total: 58.4, courier: 'Azərpoçt', address: 'Xətai pr. 30, Bakı' },
  { id: '10475', name: 'Tural Məmmədov', phone: '+994 50 238 71 47', placed: '2026-10-21T14:30', status: 'Delivered', total: 310, courier: 'AzərExpress', address: 'Bülbül pr. 5, Bakı' },
]

/** every order, newest first (a copy: the page owns what it changes) */
export const orders = async () => ORDERS.map((o) => ({ ...o }))
