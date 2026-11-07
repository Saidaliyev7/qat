// An Angular remote that qat builds (no Angular CLI): the expose is the component behind
// @qatjs/bridge-angular/mount, and Angular (@angular/*, rxjs, tslib) is built once into
// assets/shared/ as a singleton. Its inputs and outputs come from the class. A Qat shell gets
// <ngorders-table>. (angular-widgets beside it is built by the Angular CLI and carries its own.)
export default {
  name: 'ngorders',
  framework: 'angular',
  exposes: { './Table': './src/orders-table.component.ts' },
}
