/** @jsxImportSource @qatjs/core */
import type { QatNode } from '@qatjs/core/jsx-runtime';
declare function Tab({ label }: {
    label: string;
}): import("@qatjs/core").QatComponentResult<never, never>;
declare function Tabs({ children }: {
    children?: () => QatNode;
}): import("@qatjs/core").QatComponentResult<never, never>;
export default Tabs;
declare namespace Tabs {
    export { Tab };
}
