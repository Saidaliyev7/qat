// SPDX-License-Identifier: MIT
/**
 * Core trimming's one rule, on its own (D371): does a trimmed core leave out what `use` names — a
 * unit (`transition`), or a delegated event type outside its table (`events.delegated:keydown`)?
 * Pure, and it imports nothing: the boot asks it for each remote before any module runs, and
 * `qatjs federate check` asks it before a deploy.
 * @example leftOut({ trimmed: ['transition'], events: ['click'] }, 'events.delegated:keydown') // true
 */
// (built apart: the boot carries its own copy inline, and no chunk is shared for one function)
export const leftOut = (core: { trimmed?: string[]; events?: string[] }, use: string): boolean => {
  const [unit, type] = use.split(':')
  return core.trimmed!.includes(unit) || !!(core.events && type && !core.events.includes(type))
}
