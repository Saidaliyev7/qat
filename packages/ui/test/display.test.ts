// @vitest-environment happy-dom
// qat/ui wave 2 (9b B2), both surfaces: the components that show — badge, avatar, progress,
// skeleton, empty state, timeline, card, KPI, banner and callout, stepper. What they say to a
// screen reader (names, roles, values) and the states the design lists.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))

for (const surface of ['qx', 'tsx']) {
  describe(`display (.${surface})`, () => {
    it('Badge: the tone as a class, the text says the status; the dot variant', async () => {
      const { default: Badge } = await load(`badge/badge.${surface}`)
      const a = await mount(Badge, { tone: 'success', children: () => 'Delivered' })
      const b = await mount(Badge, { dot: true, children: () => 'Online' })
      expect([a.q('span').className, a.text(), b.q('span').className]).toEqual(['ui-badge ui-tone-success', 'Delivered', 'ui-badge ui-tone-neutral ui-badge-dot'])
    })
    it('Avatar: initials named by the name, or the photo with the name as alt; the status in words; a group ends with +N', async () => {
      const { Avatar, AvatarGroup, initials } = await load(`avatar/avatar.${surface}`)
      const a = await mount(Avatar, { name: 'Leyla Məmmədova', size: 40, status: 'online' })
      const p = await mount(Avatar, { name: 'Rəşad Əliyev', src: '/r.png' })
      const g = await mount(AvatarGroup, { names: ['Leyla M', 'Rəşad Ə', 'Nigar H', 'Orxan Q'], max: 2 })
      expect([initials('nigar hüseynova bəy'), a.q('[role=img]').getAttribute('aria-label'), a.q('[role=img]').textContent, a.q('.ui-avatar-status').getAttribute('aria-label'), a.q('.ui-avatar').className]).toEqual(['NH', 'Leyla Məmmədova', 'LM', 'online', 'ui-avatar ui-avatar-40'])
      expect(p.q('img').getAttribute('alt')).toBe('Rəşad Əliyev')
      expect([g.q('[role=group]').getAttribute('aria-label'), g.all('.ui-avatar').map((x) => x.getAttribute('aria-label')), g.all('.ui-avatar')[2].textContent]).toEqual(['4 people', ['Leyla M', 'Rəşad Ə', 'and 2 more'], '+2'])
    })
    it('Progress: a named progressbar with its value and the percentage; indeterminate has no value', async () => {
      const { Progress, ProgressCircle } = await load(`progress/progress.${surface}`)
      const p = await mount(Progress, { label: 'Upload', value: 31, max: 50 })
      const bar = p.q('[role=progressbar]')
      expect([bar.getAttribute('aria-label'), bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax'), p.q('.ui-progress-fill').style.width, p.q('.ui-progress-value').textContent]).toEqual(['Upload', '31', '50', '62%', '62 %'])
      const i = await mount(Progress, { label: 'Exporting' })
      expect([i.q('[role=progressbar]').hasAttribute('aria-valuenow'), i.q('[role=progressbar]').classList.contains('ui-indeterminate'), i.q('.ui-progress-value')]).toEqual([false, true, null])
      const c = await mount(ProgressCircle, { label: 'Sync', value: 50 })
      expect([c.q('[role=progressbar]').getAttribute('aria-valuenow'), c.q('.ui-circle-fill').getAttribute('stroke-dasharray')]).toEqual(['50', '28.275 56.55'])
    })
    it('Skeleton: one "Loading" status, the shapes hidden; 60 / 90 / 75 % lines, an avatar and a button', async () => {
      const { default: Skeleton } = await load(`skeleton/skeleton.${surface}`)
      const t = await mount(Skeleton, { lines: 4, avatar: true, button: true })
      expect([t.q('[role=status]').getAttribute('aria-label'), t.all('.ui-skel-line').map((l) => l.style.width), !!t.q('.ui-skel-avatar[aria-hidden=true]'), !!t.q('.ui-skel-button')]).toEqual(['Loading', ['60%', '90%', '75%', '60%'], true, true])
    })
    it('EmptyState: the default icon, the title, what to do and the action', async () => {
      const { default: EmptyState } = await load(`empty/empty.${surface}`)
      const t = await mount(EmptyState, { title: () => 'No orders match', children: () => 'Try fewer filters.', action: () => 'Clear filters' })
      expect([!!t.q('svg.ui-empty-icon[aria-hidden=true]'), t.q('.ui-empty-title').textContent, t.q('.ui-empty-body').textContent, t.q('.ui-empty-action').textContent]).toEqual([true, 'No orders match', 'Try fewer filters.', 'Clear filters'])
    })
    it('Timeline: an ordered list, a <time> when the item gives one, the tone on the dot', async () => {
      const { default: Timeline } = await load(`timeline/timeline.${surface}`)
      const t = await mount(Timeline, { label: 'History', items: [{ title: 'Delivered', time: '11:12', datetime: '2026-10-23T11:12', tone: 'success' }, { title: 'Placed', time: '09:41' }] })
      expect([t.q('ol').getAttribute('aria-label'), t.all('li').map((l) => l.textContent), t.q('time')?.getAttribute('datetime'), t.all('time').length, t.q('.ui-timeline-dot').className]).toEqual(['History', ['Delivered11:12', 'Placed09:41'], '2026-10-23T11:12', 1, 'ui-timeline-dot ui-tone-success'])
    })
    it('Card: media, title, description, footer; with href the title is the link', async () => {
      const { default: Card } = await load(`card/card.${surface}`)
      const t = await mount(Card, { title: () => 'Saffron tea', description: () => 'From Bilgəh.', footer: () => '7.90 ₼', href: '/tea', selected: true })
      expect([t.q('a.ui-card-title')?.getAttribute('href'), t.q('a').textContent, t.q('.ui-card-desc').textContent, t.q('.ui-card-foot').textContent, t.q('article').className]).toEqual(['/tea', 'Saffron tea', 'From Bilgəh.', '7.90 ₼', 'ui-card ui-card-link ui-selected'])
      const plain = await mount(Card, { title: () => 'Express delivery' })
      expect([plain.q('a'), plain.q('span.ui-card-title').textContent]).toEqual([null, 'Express delivery'])
    })
    it('Kpi: the value, the change in words with its tone (good up or down), a hidden sparkline', async () => {
      const { default: Kpi, points } = await load(`kpi/kpi.${surface}`)
      const up = await mount(Kpi, { label: 'Orders today', value: 184, delta: 12, deltaText: '12 % on yesterday', spark: [1, 3, 2] })
      const late = await mount(Kpi, { label: 'Late deliveries', value: 7, delta: 3, deltaText: '3 more than yesterday', good: 'down' })
      expect([up.q('.ui-kpi-value').textContent, up.q('.ui-kpi-delta').textContent, up.q('.ui-kpi-delta').classList.contains('ui-kpi-success'), up.q('.ui-kpi-spark')?.getAttribute('aria-hidden'), late.q('.ui-kpi-delta').classList.contains('ui-kpi-danger')]).toEqual(['184', '12 % on yesterday', true, 'true', true])
      expect(points([0, 10, 5])).toBe('0,22 50,2 100,12')
    })
    it('Banner: a status, an alert for danger; the action; dismiss hides it and emits; Callout', async () => {
      const { Banner, Callout } = await load(`banner/banner.${surface}`)
      let gone = 0
      const t = await mount(Banner, { tone: 'warning', dismissible: true, action: () => 'Change courier', children: () => 'Azərpoçt is not collecting today.', 'on:dismiss': () => gone++ })
      expect([t.q('[role=status]').className, t.q('.ui-banner-text').textContent, t.q('.ui-banner-action').textContent]).toEqual(['ui-banner ui-banner-warning', 'Azərpoçt is not collecting today.', 'Change courier'])
      ;(t.q('[aria-label=Dismiss]') as HTMLButtonElement).click()
      expect([t.q('.ui-banner'), gone]).toEqual([null, 1])
      const d = await mount(Banner, { tone: 'danger', children: () => 'Payments are down.' })
      expect([!!d.q('[role=alert]'), d.q('[aria-label=Dismiss]')]).toEqual([true, null])
      const c = await mount(Callout, { children: () => 'Derived values are lazy.' })
      expect(c.q('.ui-callout').textContent).toBe('Derived values are lazy.')
    })
    it('Stepper: done steps checked and said "done", the current one aria-current; navigable done steps are buttons that emit', async () => {
      const { default: Stepper } = await load(`stepper/stepper.${surface}`)
      const got: number[] = []
      const t = await mount(Stepper, { label: 'Checkout', steps: ['Recipient', 'Delivery', 'Payment'], current: 1, navigable: true, 'on:step': (i: number) => got.push(i) })
      const steps = t.all('.ui-step')
      expect([t.q('ol').getAttribute('aria-label'), steps.map((s) => s.textContent), steps.map((s) => s.getAttribute('aria-current')), t.all('.ui-step-line').length]).toEqual(['Checkout', ['Recipient (done)', '2Delivery', '3Payment'], [null, 'step', null], 2])
      ;(t.q('.ui-step-go') as HTMLButtonElement).click()
      expect(got).toEqual([0])
      const still = await mount(Stepper, { steps: ['A', 'B'], current: 1 })
      expect(still.q('button')).toBe(null)
    })
  })
}
