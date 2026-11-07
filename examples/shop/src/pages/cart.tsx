// The cart, written in standard .tsx (additions §3): explicit reads, control-flow components.
import { t } from '@qatjs/core/i18n'
import { For, If } from '@qatjs/core'
import { Head } from '@qatjs/head'
import { cart } from '../stores/cart.js'
import { to } from '../routes.js'

export default function Cart() {
  return (
    <section class="cart">
      <Head>
        <title>{t('title.cart')}</title>
      </Head>
      <h1>{t('cart.heading')}</h1>
      <If when={cart.count() > 0} fallback={<p class="empty">{t('cart.empty')}</p>}>
        <ul class="lines">
          <For each={cart.items()} key={(line) => line.id}>
            {(line) => (
              <li>
                {line().name} × {line().qty} <button class="remove" on:click={() => cart.remove(line().id)}>{t('cart.remove')}</button>
              </li>
            )}
          </For>
        </ul>
        <p class="total">{t('cart.total', { total: cart.total() })}</p>
        <a class="btn" href={to.checkout()}>{t('cart.checkout')}</a>
      </If>
    </section>
  )
}
