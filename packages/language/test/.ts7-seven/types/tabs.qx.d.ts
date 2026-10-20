/** @jsxImportSource qat */
import type { QatNode } from 'qat/jsx-runtime';
declare function Tab({ label }: {
    label: string;
}): import("qat").QatComponentResult<never, never>;
declare function Tabs({ children }: {
    children?: () => QatNode;
}): import("qat").QatComponentResult<never, never>;
export default Tabs;
declare namespace Tabs {
    export { Tab };
}
