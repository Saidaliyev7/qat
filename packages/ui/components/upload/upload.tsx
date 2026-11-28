// <FileUpload> (qat/ui, 9b B2 wave 3), the .tsx twin of upload.qx: the same component, the same output.
import { For, If, emits, shallow, state, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { uid, say, listOf } from '../_core/core.ts'
import '../_core/core.css'
import './upload.css'

export interface UploadItem {
  id: string
  name: string
  size: number
  /** 0–100 while it uploads */
  progress?: number
  error?: string
}

/** a size as people read it: 184 KB, 12.4 MB */
export const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`
/** whether `file` is of a kind `accept` names (".pdf,image/*") */
export const accepts = (file: { name: string; type: string }, accept?: string) =>
  !accept ||
  accept
    .split(',')
    .some(
      (a) => (
        (a = a.trim().toLowerCase()),
        a.startsWith('.')
          ? file.name.toLowerCase().endsWith(a)
          : a.endsWith('/*')
            ? file.type.startsWith(a.slice(0, -1))
            : file.type === a
      ),
    )

export default function FileUpload(
  props: {
    label: string
    accept?: string
    maxSize?: number
    multiple?: boolean
    hint?: QatNode
    items?: UploadItem[]
    disabled?: boolean
  } & Events<{ add: File[]; remove: string; retry: string }>,
) {
  const emit = emits<{ add: File[]; remove: string; retry: string }>()
  const refused = shallow<UploadItem[]>([])
  const over = state(false)
  let input!: HTMLInputElement
  const id = `${uid('upload')}` // (a template literal: a string, not a signal)
  const take = (list: FileList | null) => {
    const files = [...(list ?? [])].slice(0, props.multiple ? undefined : 1)
    const why = (f: File) =>
      !accepts(f, props.accept)
        ? say('wrongKind', 'Not a kind this takes ({accept})', { accept: props.accept })
        : props.maxSize && f.size > props.maxSize
          ? say('tooLarge', 'Too large. The limit is {limit}.', { limit: bytes(props.maxSize) })
          : ''
    const refuse = (f: File) => ({ id: uid('refused'), name: f.name, size: f.size, error: why(f) })
    refused.set([...refused(), ...files.filter(why).map(refuse)])
    const ok = files.filter((f) => !why(f))
    if (ok.length) emit('add', ok)
  }
  return (
    <div class="ui-upload" class:ui-disabled={props.disabled}>
      <span id={id} class="ui-field-label">
        {props.label}
      </span>
      <div
        class="ui-drop"
        class:ui-over={over()}
        role="group"
        aria-labelledby={id}
        on:dragover={withModifiers(() => !props.disabled && over.set(true), ['prevent'])}
        on:dragleave={() => over.set(false)}
        on:drop={withModifiers(
          (e: DragEvent) => (over.set(false), !props.disabled && take(e.dataTransfer?.files ?? null)),
          ['prevent'],
        )}
      >
        <svg
          class="ui-drop-icon"
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M10 13V4M6 8l4-4 4 4M4 13v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"></path>
        </svg>
        <span>
          {props.multiple ? say('dropFiles', 'Drop files here or') : say('dropFile', 'Drop a file here or')}{' '}
          <button type="button" class="ui-drop-choose" disabled={props.disabled} on:click={() => input.click()}>
            {props.multiple ? say('chooseFiles', 'choose files') : say('chooseFile', 'choose one')}
          </button>
        </span>
        <If when={props.hint}>
          <span class="ui-drop-hint">{props.hint}</span>
        </If>
        <input
          ref={input}
          type="file"
          hidden
          aria-label={props.label}
          accept={props.accept}
          multiple={props.multiple}
          on:change={(e, el, files: FileList | null) => {
            // (emptied whatever `add` does: with its handler's error the field kept the file, and choosing it again changed nothing)
            try {
              take(files)
            } finally {
              el.value = ''
            }
          }}
        />
      </div>
      <If when={listOf(props.items).length || refused().length}>
        <ul class="ui-files" aria-label={say('filesOf', '{label}: files', { label: props.label })}>
          <For each={[...listOf(props.items), ...refused()]} key={(f) => f.id}>
            {(f) => (
              <li class="ui-file">
                <span class="ui-file-name">{f().name}</span>
                <span class="ui-file-size">{bytes(f().size)}</span>
                <If
                  when={f().error && !refused().includes(f())}
                  fallback={
                    <button
                      type="button"
                      class="ui-file-remove"
                      aria-label={say('removeItem', 'Remove {name}', { name: f().name })}
                      on:click={() =>
                        refused().includes(f())
                          ? refused.set(refused().filter((r) => r !== f()))
                          : emit('remove', f().id)
                      }
                    >
                      <svg
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                      >
                        <path d="M5 5l10 10M15 5L5 15"></path>
                      </svg>
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="ui-file-action"
                    aria-label={say('retryFile', 'Retry {name}', { name: f().name })}
                    on:click={() => emit('retry', f().id)}
                  >
                    {say('retry', 'Retry')}
                  </button>
                </If>
                <If
                  when={f().error}
                  fallback={
                    <If when={f().progress !== undefined && f().progress! < 100}>
                      <span
                        class="ui-file-progress"
                        role="progressbar"
                        aria-label={say('uploading', 'Uploading {name}', { name: f().name })}
                        aria-valuenow={f().progress}
                        aria-valuemin="0"
                        aria-valuemax="100"
                      >
                        <span style:width={f().progress + '%'}></span>
                      </span>
                    </If>
                  }
                >
                  <span class="ui-file-error">
                    <svg
                      viewBox="0 0 20 20"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    >
                      <circle cx="10" cy="10" r="7"></circle>
                      <path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path>
                    </svg>
                    {f().error}
                  </span>
                </If>
              </li>
            )}
          </For>
        </ul>
      </If>
    </div>
  )
}
