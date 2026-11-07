// SPDX-License-Identifier: MIT
/**
 * Server stand-ins for browser-only runtime entries (a server build resolves them here):
 * `@qatjs/core/style` collects scoped CSS for the page's <head> instead of adopting a stylesheet, and
 * `<Portal>` renders nothing (its content is the browser's).
 */
import { current } from './context'

export function css(id: string, text: string): void {
  current()?.css.set(id, text)
}

export function Portal(): null {
  return null
}
