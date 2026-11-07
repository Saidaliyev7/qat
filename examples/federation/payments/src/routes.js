// A route table on its own (no router() call: the shell's router mounts it below its prefix).
import { page } from '@qatjs/router'

export default {
  '/': page('./pages/checkout.qx'),
  '/:id': page('./pages/receipt.qx', { load: ({ params }) => ({ id: params.id, total: 42 }) }),
}
