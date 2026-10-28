// The code blocks' two live parts (plugins/code.js renders the rest at build): hovering a reactive
// name lights every place the block reads it and says so in the bar; Copy copies the code (never the
// line numbers: they are a CSS counter). Delegated from the document, installed once by the site layout.

const CONCEPT = { state: 'state', derived: 'derived', load: 'load', effect: 'an effect' }

/** lights `id`'s reads in `block` (none: `id` null) */
function light(block, id) {
  if (block.dataset.lit === (id ?? '')) return
  block.dataset.lit = id ?? ''
  const reads = id ? block.querySelectorAll(`.q-id[data-id="${CSS.escape(id)}"]`) : []
  block.classList.toggle('lit', !!id)
  for (const el of block.querySelectorAll('.q-id.on')) el.classList.remove('on')
  for (const el of reads) el.classList.add('on')
  const status = block.querySelector('.code-status')
  if (!status) return
  const concept = reads[0] && [...reads[0].classList].find((c) => c.startsWith('q-') && c !== 'q-id')?.slice(2)
  status.textContent = id ? `${id} is ${CONCEPT[concept] ?? concept}, read in ${reads.length} ${reads.length === 1 ? 'place' : 'places'}` : status.dataset.status
}

/** installs the listeners; returns their removal */
export function codeBlocks() {
  const over = (e) => {
    const block = e.target.closest?.('.code')
    if (block) light(block, e.target.closest('.q-id')?.dataset.id ?? null)
  }
  const out = (e) => {
    const block = e.target.closest?.('.code')
    if (block && !block.contains(e.relatedTarget)) light(block, null)
  }
  const click = (e) => {
    const button = e.target.closest?.('.code-copy')
    if (!button) return
    navigator.clipboard?.writeText(button.closest('.code').querySelector('pre').innerText)
    button.textContent = 'Copied'
    setTimeout(() => (button.textContent = 'Copy'), 1500)
  }
  // (Copy works with JavaScript only: site.css shows it under html.js)
  document.documentElement.classList.add('js')
  document.addEventListener('mouseover', over)
  document.addEventListener('mouseout', out)
  document.addEventListener('click', click)
  return () => {
    document.removeEventListener('mouseover', over)
    document.removeEventListener('mouseout', out)
    document.removeEventListener('click', click)
  }
}
