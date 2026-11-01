// Written by qat migrate from the routes in App.jsx: that component is the layout
// (its <qat-outlet /> shows the page); each page is a split point.
import { layout, page, router } from '@qat/router'

export default router({
  '/': layout("./App.qx", {
    "/cart": page("./pages/Cart.qx"),
    "/checkout": page("./pages/Checkout.qx"),
    "/checkout/:step": page("./pages/Checkout.qx"),
  }),
})
