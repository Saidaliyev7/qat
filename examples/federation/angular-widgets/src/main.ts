// The expose: Angular's own Custom Element (@angular/elements) behind the bridge contract.
import { provideZonelessChangeDetection } from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { createCustomElement } from '@angular/elements'
import { adapter } from '@qatjs/bridge-angular/remote'
import { RatingComponent } from './rating.component'

const app = await createApplication({ providers: [provideZonelessChangeDetection()] })
export default adapter(createCustomElement(RatingComponent, { injector: app.injector }), 'ngwidgets-rating-ng')
