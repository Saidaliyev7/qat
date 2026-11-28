// <Pagination> (qat/ui, 9b B2 wave 3), the .tsx twin of pagination.qx: the same component, the same output.
import { For, If, emits, state, watch, type Events } from '@qatjs/core'
import './pagination.css'
import { say } from '../_core/core.ts'

/**
 * the pages shown: 1, …, the current one with `around` on each side, …, the last (0 is a gap).
 * Named, not walked to (D356): a walk from 1 to `pages` did not end when `pages` was Infinity — a
 * total divided by a page size of 0 — and the page with it; a count that is no number is no page.
 */
export const pageWindow = (page: number, pages: number, around = 1) => {
  const out: number[] = []
  pages = Math.floor(pages)
  page = +page || 1
  if (!(pages >= 1)) return out
  const from = Math.max(2, page - around)
  const to = Math.min(pages - 1, page + around)
  out.push(1)
  if (from > 2 && pages > 2) out.push(0)
  for (let p = from; p <= to; p++) out.push(p)
  if (Math.max(to, 1) < pages - 1 && out[out.length - 1] !== 0) out.push(0)
  if (pages > 1 && pages < Infinity) out.push(pages)
  return out
}

export default function Pagination(
  props: { pages: number; page?: number; label?: string; around?: number } & Events<{ 'update:page': number }>,
) {
  const emit = emits<{ 'update:page': number }>()
  const at = state(props.page ?? 1)
  let nav!: HTMLElement
  watch(
    () => props.page,
    (v) => at.set(v ?? 1),
  )
  const go = (p: number) => {
    at.set(Math.max(1, Math.min(props.pages, p)))
    emit('update:page', at())
    // (the pages around it are drawn anew: the focus goes to the current one, not to the page's body)
    if (!nav.contains(document.activeElement)) nav.querySelector<HTMLElement>('[aria-current=page]')?.focus()
  }
  return (
    <nav ref={nav} class="ui-pagination" aria-label={props.label ?? say('pagination', 'Pagination')}>
      <button
        type="button"
        class="ui-page ui-page-step"
        aria-label={say('prevPage', 'Previous page')}
        disabled={at() <= 1}
        on:click={() => go(at() - 1)}
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 5l-5 5 5 5"></path>
        </svg>
      </button>
      <For each={pageWindow(at(), props.pages, props.around)}>
        {(p) => (
          <If
            when={p}
            fallback={
              <span class="ui-page ui-page-gap" aria-hidden="true">
                …
              </span>
            }
          >
            <button
              type="button"
              class="ui-page"
              aria-label={say('page', 'Page {n}', { n: p })}
              aria-current={p === at() ? 'page' : undefined}
              on:click={() => go(p)}
            >
              {p}
            </button>
          </If>
        )}
      </For>
      <button
        type="button"
        class="ui-page ui-page-step"
        aria-label={say('nextPage', 'Next page')}
        disabled={at() >= props.pages}
        on:click={() => go(at() + 1)}
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M8 5l5 5-5 5"></path>
        </svg>
      </button>
    </nav>
  )
}
