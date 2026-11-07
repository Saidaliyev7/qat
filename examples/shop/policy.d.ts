// Written by qat (from policy.json): the permissions can() accepts. Do not edit.
export {}
declare module '@qatjs/policy' {
  interface Permissions {
    /** Place an order */
    "orders.place": true
    /** Cancel an order */
    "orders.cancel": true
    /** Edit a product */
    "products.edit": true
    /** See the sales reports */
    "reports.view": true
  }
}
