// Both adapters behind the one onError: what a {try} does not catch goes to Sentry and to an
// OpenTelemetry collector (the e2e intercepts both endpoints).
import { onError, render } from '@qatjs/core'
import { sentry } from '@qatjs/report-sentry'
import { otel } from '@qatjs/report-otel'
import Boom from './boom.qx'

// (report: true — the page's state goes with each event; opt-in since 14 D H1)
const toSentry = sentry({ dsn: `${location.protocol}//publickey@${location.host}/42`, release: 'report-cases@1', report: true })
const toOtel = otel({ endpoint: '/otel/v1/logs', service: 'report-cases' })
onError((e) => (toSentry(e), toOtel(e)))

render(Boom, document.getElementById('app'))
