// (the corpus's data: what static() reads at build)
export const ROUTES = [{ path: '/', title: 'Home', nav: true }, { path: '/cart', title: 'Cart', nav: true }, { path: '/admin', title: 'Admin', nav: false }]
export const buildMenu = (routes) => routes.filter((r) => r.nav).map((r) => ({ href: r.path, label: r.title }))
