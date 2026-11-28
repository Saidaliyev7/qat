// the catalog and the order form are rendered at build; every other path is the browser's
export default { ssr: false, prerender: ['/', '/order'] }
