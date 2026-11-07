import { render } from '@qatjs/core'
// (the gallery shows an Azerbaijani date picker in an English page, so it imports az's names itself;
// an app configured for az — locales/az.json or <html lang="az"> — gets them without this line, D241)
import '@qatjs/ui/intl-az'
import Gallery from './gallery.qx'

render(Gallery, document.getElementById('app'))
