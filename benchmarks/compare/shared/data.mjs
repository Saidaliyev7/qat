// The catalog's 500 items: the same for every implementation and every run (a seeded generator).
const FIRST = ['Classic', 'Compact', 'Everyday', 'Field', 'Heritage', 'Mini', 'Pro', 'Studio', 'Travel', 'Urban']
const THING = ['Backpack', 'Bottle', 'Cap', 'Chair', 'Desk', 'Earbuds', 'Grinder', 'Jacket', 'Kettle', 'Lamp', 'Mouse', 'Notebook', 'Pan', 'Speaker', 'Sneakers', 'Soundbar', 'Turntable', 'Vase', 'Wallet', 'Watch']
const CITY = ['Bakı', 'Gəncə', 'Sumqayıt', 'Şəki', 'Lənkəran', 'Naxçıvan', 'Quba', 'Şamaxı']
let seed = 42
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
export const items = Array.from({ length: 500 }, (_, i) => {
  const name = `${FIRST[Math.floor(rnd() * FIRST.length)]} ${THING[Math.floor(rnd() * THING.length)]} ${i + 1}`
  return { id: i + 1, name, city: CITY[Math.floor(rnd() * CITY.length)], price: Math.round((5 + rnd() * 495) * 100) / 100, stock: Math.floor(rnd() * 40), about: `${name}: made to be used every day, and to last.` }
})
