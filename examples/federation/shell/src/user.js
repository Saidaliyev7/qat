// The shell's state, given to remotes through context: the token is a global symbol, so a remote
// can name it without importing the shell. Reactive across apps because every app on the page uses
// the one shared qat runtime.
import { signal } from '@qatjs/core'

export const User = Symbol.for('shop.user')
export const user = signal('Ada')
