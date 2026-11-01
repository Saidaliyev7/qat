// Security review 14-d: @qat/server/vault's escrow gate. GET /__qat/vault/escrow is refused unless
// the operator's `release` allows it; a PUT to the same id answers 409 with the stored record.
// Run: npx vitest run reports/14-d/security/vault-escrow.test.ts
import { describe, expect, it } from 'vitest'
import { memory, vault } from '../../../packages/server/src/vault'

describe('escrow record and the release gate', () => {
  it('GET is 403 without release; a PUT to the same id returns the record in its 409 body', async () => {
    const api = vault({ owner: () => 'ada', store: memory(), release: () => false })
    const url = 'http://app.test/__qat/vault/escrow'
    const put = (body: unknown) => api.handle(new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
    // what deposit() writes (packages/vault/src/escrow.ts:26): the operator share and the wrapped root
    const record = { blob: JSON.stringify({ share: 'T1BFUkFUT1ItU0hBUkU=', w: 'V1JBUFBFRA==' }), version: 1, base: 0 }
    expect((await put(record))!.status).toBe(200)

    const get = await api.handle(new Request(url))
    console.log('GET escrow            ->', get!.status)
    expect(get!.status).toBe(403)

    const again = await put({ blob: 'x', version: 2, base: 1 })
    const body = await again!.json()
    console.log('PUT escrow (conflict) ->', again!.status, 'body.blob =', body.blob)
    expect(again!.status).toBe(409)
    expect(JSON.parse(body.blob).share).toBe('T1BFUkFUT1ItU0hBUkU=')
  })
})
