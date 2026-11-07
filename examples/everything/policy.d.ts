// Written by qat (from policy.json): the permissions can() accepts. Do not edit.
export {}
declare module '@qatjs/policy' {
  interface Permissions {
    /** See the orders */
    "orders.read": true
    /** Move orders to a courier */
    "orders.move": true
    /** Comment on an order */
    "orders.comment": true
    /** Read the event log */
    "log.read": true
    /** See the report */
    "reports.view": true
  }
}
