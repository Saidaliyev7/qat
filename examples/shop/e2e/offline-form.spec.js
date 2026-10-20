// @qat/form/offline without a service worker (every server mode): a submission without network is
// queued in IndexedDB, and the `online` event replays the queue in order. pwa.spec.js runs the same
// cases with the --pwa service worker.
import { test } from '@playwright/test'
import { conflict, queueAndReplay } from './offline-form.cases.js'

test('offline form: offline → two submissions queued (count 2) → online → replayed in order → onSubmitted', async ({ page, context }) => {
  await queueAndReplay(page, context)
})

test('offline form: a replayed submission answered 409 shows the server’s message as the form error and calls onFailed', async ({ page, context }) => {
  await conflict(page, context)
})
