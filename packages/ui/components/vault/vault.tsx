// <VaultUnlock>, <RecoveryCode> (qat/ui, Phase 13.2, D319), the .tsx twin of vault.qx: the same components, the same output.
import { For, If, derived, emits, mount, state, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { uid, say } from '../_core/core.ts'
import Button from '../button/button.tsx'
import { Banner } from '../banner/banner.tsx'
import { Checkbox } from '../checkbox/checkbox.tsx'
import { PasswordField, TextArea } from '../input/input.tsx'
import '../input/input.css'
import './vault.css'

/** what <VaultUnlock> drives: `@qatjs/vault`'s `vault` (or anything of its shape) */
export interface VaultLike {
  status(): 'opening' | 'new' | 'locked' | 'unlocked'
  weak(): boolean
  passkeys(): Promise<boolean>
  create(o?: { passphrase?: string }): Promise<string[]>
  unlock(o?: { passphrase?: string }): Promise<void>
  recover(code: string, o?: { passkey?: boolean; passphrase?: string }): Promise<void>
}

export function RecoveryCode(props: { words?: string[] } & Events<{ done: undefined; submit: string }>) {
  const emit = emits<{ done: undefined; submit: string }>()
  const kept = state(false)
  const code = state('')
  const id = `${uid('recovery')}` // (a template literal: a string, not a signal)
  return (
    <div class="ui-recovery">
      <If
        when={props.words?.length}
        fallback={
          <form class="ui-recovery-form" on:submit={withModifiers(() => emit('submit', code()), ['prevent'])}>
            <TextArea
              label={say('recoveryEnter', 'Your 12 recovery words')}
              help={say('recoveryEnterHelp', 'In order, separated by spaces')}
              rows={3}
              value={code()}
              {...{ 'on:update:value': (v: string) => code.set(v) }}
            />
            <Button variant="primary" type="submit">
              {say('recoveryOpen', 'Open with the code')}
            </Button>
          </form>
        }
      >
        <h3 id={id} class="ui-recovery-title">
          {say('recoveryTitle', 'Your recovery code')}
        </h3>
        <p class="ui-recovery-text">
          {say(
            'recoveryOnce',
            'Write these 12 words down, in order, and keep them somewhere safe. They are shown once. If every passkey is lost, they are the only way back in: without them the vault cannot be opened, by anyone.',
          )}
        </p>
        <ol class="ui-recovery-words" aria-labelledby={id}>
          <For each={props.words}>{(w) => <li class="ui-recovery-word">{w}</li>}</For>
        </ol>
        <Checkbox
          label={say('recoveryKept', 'I have written them down')}
          checked={kept()}
          {...{ 'on:update:checked': (v: boolean) => kept.set(v) }}
        />
        <Button variant="primary" disabled={!kept()} on:click={() => emit('done', undefined)}>
          {say('recoveryDone', 'Continue')}
        </Button>
      </If>
    </div>
  )
}

export function VaultUnlock(props: { vault: VaultLike; children?: QatNode }) {
  const step = state<'start' | 'passphrase' | 'recover' | 'words'>('start')
  const words = state<string[]>([])
  const pass = state('')
  const error = state('')
  const busy = state(false)
  const prf = state(true)
  const id = `${uid('vault')}` // (a template literal: a string, not a signal)
  mount(() => {
    props.vault.passkeys().then((v) => prf.set(v))
  })
  const run = async (f: () => Promise<unknown>) => {
    busy.set(true)
    error.set('')
    try {
      await f()
      // (it opened: the passphrase is not kept, and a vault locked again starts from the start)
      pass.set('')
      if (step() !== 'words') step.set('start')
    } catch (e: any) {
      if (e?.code === 'no-prf') (prf.set(false), step.set('passphrase'))
      error.set(
        e?.code === 'wrong-key'
          ? say('vaultWrongKey', 'That does not open this vault')
          : e?.code === 'no-prf'
            ? say('vaultNoPrf', 'This passkey cannot hold a key here: use a passphrase')
            : say('vaultFailed', 'The vault did not open. Try again.'),
      )
    } finally {
      busy.set(false)
    }
  }
  const make = () =>
    run(
      async () => (
        words.set(await props.vault.create(step() === 'passphrase' || !prf() ? { passphrase: pass() } : {})),
        step.set('words')
      ),
    )
  const open = () => run(() => props.vault.unlock())
  // (the children are made once and kept: hidden while locked — a locked store holds its initial state)
  const shown = derived(() => props.vault.status() === 'unlocked' && step() !== 'words')
  return (
    <div class="ui-vault-gate">
      <If when={shown() && props.vault.weak()}>
        <Banner tone="warning">{say('vaultWeak', 'Opened with a passphrase: weaker than a passkey')}</Banner>
      </If>
      <div class="ui-vault-open" hidden={!shown()}>
        {props.children}
      </div>
      <If when={!shown()}>
        <section class="ui-vault" aria-labelledby={id} aria-busy={busy() ? 'true' : undefined}>
          <If
            when={step() === 'words'}
            fallback={
              <If
                when={props.vault.status() === 'opening'}
                fallback={
                  <>
                    <h2 id={id} class="ui-vault-title">
                      {props.vault.status() === 'new'
                        ? say('vaultNewTitle', 'Create your vault')
                        : say('vaultLockedTitle', 'Unlock your vault')}
                    </h2>
                    <p class="ui-vault-text">
                      {props.vault.status() === 'new'
                        ? say(
                            'vaultNewText',
                            'What you keep here is encrypted on this device. The server keeps a copy it cannot read.',
                          )
                        : say('vaultLockedText', 'Open it with the passkey you made it with.')}
                    </p>
                    <If when={error()}>
                      <p class="ui-vault-error" role="alert">
                        {error()}
                      </p>
                    </If>
                    <If
                      when={step() === 'recover'}
                      fallback={
                        <If
                          when={step() === 'passphrase' || !prf()}
                          fallback={
                            <Button
                              variant="primary"
                              loading={busy()}
                              on:click={() => (props.vault.status() === 'new' ? make() : open())}
                            >
                              {props.vault.status() === 'new'
                                ? say('vaultCreatePasskey', 'Create with a passkey')
                                : say('vaultUnlockPasskey', 'Unlock with a passkey')}
                            </Button>
                          }
                        >
                          <PasswordField
                            label={say('vaultPassphrase', 'Passphrase')}
                            autocomplete={props.vault.status() === 'new' ? 'new-password' : 'current-password'}
                            help={say(
                              'vaultWeaker',
                              'Weaker than a passkey: a passphrase can be guessed. Use a long one.',
                            )}
                            value={pass()}
                            {...{ 'on:update:value': (v: string) => pass.set(v) }}
                          />
                          <Button
                            variant="primary"
                            loading={busy()}
                            on:click={() =>
                              props.vault.status() === 'new'
                                ? make()
                                : run(() => props.vault.unlock({ passphrase: pass() }))
                            }
                          >
                            {props.vault.status() === 'new'
                              ? say('vaultCreate', 'Create the vault')
                              : say('vaultUnlock', 'Unlock')}
                          </Button>
                        </If>
                      }
                    >
                      <RecoveryCode on:submit={(c) => run(() => props.vault.recover(c, { passkey: prf() }))} />
                    </If>
                    <div class="ui-vault-other">
                      <If when={step() === 'start' && prf()}>
                        <Button variant="tertiary" on:click={() => step.set('passphrase')}>
                          {say('vaultUsePassphrase', 'Use a passphrase instead')}
                        </Button>
                      </If>
                      <If when={step() === 'start' && props.vault.status() === 'locked'}>
                        <Button variant="tertiary" on:click={() => step.set('recover')}>
                          {say('vaultUseRecovery', 'Use the recovery code')}
                        </Button>
                      </If>
                      <If when={step() !== 'start'}>
                        <Button variant="tertiary" on:click={() => (step.set('start'), error.set(''))}>
                          {say('vaultBack', 'Back')}
                        </Button>
                      </If>
                    </div>
                  </>
                }
              >
                <p id={id} class="ui-vault-text" role="status">
                  {say('vaultOpening', 'Opening the vault…')}
                </p>
              </If>
            }
          >
            <RecoveryCode words={words()} on:done={() => step.set('start')} />
          </If>
        </section>
      </If>
    </div>
  )
}
