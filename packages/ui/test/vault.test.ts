// @vitest-environment happy-dom
// qat/ui (Phase 13.2, D319): <VaultUnlock> and <RecoveryCode>, both surfaces, against a stand-in of
// @qatjs/vault's `vault` — opening, new (passkey; no PRF: the passphrase, said weaker), the recovery
// code shown once, locked (passkey, a wrong key's alert, the code), unlocked (the children; the
// weaker notice), and Azerbaijani.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.lang = ''
})
const tick = () => new Promise((r) => setTimeout(r, 0))
const fail = (code: string) => Object.assign(new Error(code), { code })
const WORDS = 'legal winner thank year wave sausage worth useful legal winner thank yellow'.split(' ')

function fake(start: 'opening' | 'new' | 'locked' | 'unlocked' = 'new', prf = true) {
  const status = signal(start)
  const weak = signal(false)
  const v = {
    status,
    weak,
    passkeys: vi.fn(async () => prf),
    create: vi.fn(async (o?: { passphrase?: string }) => (status.set('unlocked'), weak.set(!!o?.passphrase), WORDS)),
    unlock: vi.fn(async (o?: { passphrase?: string }) => (status.set('unlocked'), weak.set(!!o?.passphrase))),
    recover: vi.fn(async () => status.set('unlocked')),
  }
  return v
}
const click = (el: Element | null | undefined) => (el as HTMLButtonElement).click()
const button = (t: { all: (s: string) => HTMLElement[] }, text: string) => t.all('button').find((b) => b.textContent?.trim() === text)

for (const surface of ['qx', 'tsx']) {
  describe(`vault (.${surface})`, () => {
    it('opening: a status, nothing of what it guards', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const t = await mount(VaultUnlock, { vault: fake('opening'), children: 'SECRET NOTES' })
      expect(t.q('[role=status]').textContent).toBe('Opening the vault…')
      expect(t.q('section')).not.toBeNull()
      expect(t.q('.ui-vault-open').hidden).toBe(true)
    })

    it('new: made with a passkey, the 12 words shown once — continue only once written down — then the children', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const v = fake('new')
      const t = await mount(VaultUnlock, { vault: v, children: 'SECRET NOTES' })
      await tick()
      expect(t.q('h2').textContent).toBe('Create your vault')
      expect(t.q('section').getAttribute('aria-labelledby')).toBe(t.q('h2').id)
      click(button(t, 'Create with a passkey'))
      await tick()
      expect(v.create).toHaveBeenCalledWith({})
      expect(t.all('.ui-recovery-word').map((w) => w.textContent)).toEqual(WORDS)
      expect(t.q('ol').getAttribute('aria-labelledby')).toBe(t.q('h3').id)
      expect(t.q('.ui-vault-open').hidden).toBe(true)
      const go = button(t, 'Continue') as HTMLButtonElement
      expect(go.disabled).toBe(true)
      const box = t.q('input[type=checkbox]') as HTMLInputElement
      box.checked = true
      box.dispatchEvent(new Event('change', { bubbles: true }))
      expect((button(t, 'Continue') as HTMLButtonElement).disabled).toBe(false)
      click(button(t, 'Continue'))
      expect([t.q('.ui-vault-open').hidden, t.q('.ui-vault-open').textContent]).toEqual([false, 'SECRET NOTES'])
      expect(t.q('.ui-banner')).toBeNull()
    })

    it('no PRF: the passphrase, with the weaker notice; opened with it, the children under a warning', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const v = fake('new', false)
      const t = await mount(VaultUnlock, { vault: v, children: 'SECRET NOTES' })
      await tick()
      const field = t.q('input[type=password]') as HTMLInputElement
      expect(field.getAttribute('autocomplete')).toBe('new-password')
      expect(t.text()).toContain('Weaker than a passkey: a passphrase can be guessed.')
      field.value = 'correct horse battery staple'
      field.dispatchEvent(new Event('input', { bubbles: true }))
      click(button(t, 'Create the vault'))
      await tick()
      expect(v.create).toHaveBeenCalledWith({ passphrase: 'correct horse battery staple' })
      const box = t.q('input[type=checkbox]') as HTMLInputElement
      box.checked = true
      box.dispatchEvent(new Event('change', { bubbles: true }))
      click(button(t, 'Continue'))
      expect(t.q('.ui-banner').getAttribute('role')).toBe('status')
      expect(t.q('.ui-banner').textContent).toContain('Opened with a passphrase: weaker than a passkey')
    })

    it('a passkey that turns out to have no PRF moves to the passphrase, with an alert', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const v = fake('new')
      v.create.mockRejectedValueOnce(fail('no-prf'))
      const t = await mount(VaultUnlock, { vault: v })
      await tick()
      click(button(t, 'Create with a passkey'))
      await tick()
      await tick()
      expect(t.q('[role=alert]').textContent).toBe('This passkey cannot hold a key here: use a passphrase')
      expect(t.q('input[type=password]')).not.toBeNull()
    })

    it('locked: a passkey opens it; a wrong key is an alert, and nothing is shown', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const v = fake('locked')
      v.unlock.mockRejectedValueOnce(fail('wrong-key'))
      const t = await mount(VaultUnlock, { vault: v, children: 'SECRET NOTES' })
      await tick()
      expect(t.q('h2').textContent).toBe('Unlock your vault')
      click(button(t, 'Unlock with a passkey'))
      await tick()
      await tick()
      expect(t.q('[role=alert]').textContent).toBe('That does not open this vault')
      expect(t.q('.ui-vault-open').hidden).toBe(true)
      click(button(t, 'Unlock with a passkey'))
      await tick()
      expect([t.q('.ui-vault-open').hidden, t.q('.ui-vault-open').textContent]).toEqual([false, 'SECRET NOTES'])
    })

    it('locked: the recovery code, typed, goes to recover() (a new passkey wrapped when the browser has PRF)', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const v = fake('locked')
      const t = await mount(VaultUnlock, { vault: v, children: 'SECRET NOTES' })
      await tick()
      click(button(t, 'Use the recovery code'))
      const area = t.q('textarea') as HTMLTextAreaElement
      expect(t.q(`label[for="${area.id}"]`).textContent).toContain('Your 12 recovery words')
      area.value = WORDS.join(' ')
      area.dispatchEvent(new Event('input', { bubbles: true }))
      t.q('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await tick()
      expect(v.recover).toHaveBeenCalledWith(WORDS.join(' '), { passkey: true })
      expect([t.q('.ui-vault-open').hidden, t.q('.ui-vault-open').textContent]).toEqual([false, 'SECRET NOTES'])
    })

    it('Azerbaijani on an az page', async () => {
      ;((globalThis as any).__qat_intl ||= {}).az = (await import('../intl/az.js')).default
      document.documentElement.lang = 'az'
      const { VaultUnlock, RecoveryCode } = await load(`vault/vault.${surface}`)
      const t = await mount(VaultUnlock, { vault: fake('locked') })
      await tick()
      expect([t.q('h2').textContent, button(t, 'Passkey ilə aç')?.textContent]).toEqual(['Vault-unuzu açın', 'Passkey ilə aç'])
      const r = await mount(RecoveryCode, { words: WORDS })
      expect(r.q('h3').textContent).toBe('Bərpa kodunuz')
    })
  })
}
