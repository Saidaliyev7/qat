// An Angular remote: the Angular CLI builds it (ng build); qatjs federate only writes qat.json from
// that output. A Qat shell gets the expose as <ngwidgets-rating> (@qatjs/bridge-angular).
export default {
  name: 'ngwidgets',
  framework: 'angular',
  build: 'dist/angular/browser',
  exposes: { './Rating': { file: 'main.js', props: ['value', 'max', 'label'], events: ['rate'] } },
}
