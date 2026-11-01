// Written by qat migrate from the routes in App.jsx: that component is the layout
// (its <qat-outlet /> shows the page); each page is a split point.
import { layout, page, router } from '@qat/router'

export default router({
  '/': layout("./App.tsx", {
    "/cart": page("./pages/Cart.tsx"),
    "/checkout": page("./pages/Checkout.tsx"),
    "/checkout/:step": page("./pages/Checkout.tsx"),
  }),
})
