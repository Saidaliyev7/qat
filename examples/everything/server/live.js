// The live hub (qatjs dev and qatjs preview serve it at /__qat/live): each order's status, kept in
// memory; POST /api/status moves one (the courier's app would), and every page showing it is
// pushed the new one.
import { live } from '@qatjs/server/live'

const status = new Map([['10482', 'New'], ['10481', 'Packed'], ['10480', 'On the way']])
const hub = live({ resolve: { status: ([id]) => status.get(String(id)) ?? 'Unknown' } })
/** move an order on (the tests call it: `hub.move('10482', 'Packed')`) */
hub.move = (id, s) => (status.set(String(id), s), hub.changed('status', String(id)))
export default hub
