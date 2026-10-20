/** @jsxImportSource qat */
import type { QatNode } from 'qat/jsx-runtime';
declare function Tabs({ children }: {
    children?: () => QatNode;
}): import("qat").QatComponentResult<never, never>;
declare namespace Tabs {
    var Tab: ({ label }: {
        label: string;
    }) => import("qat").QatComponentResult<never, never>;
}
export default Tabs;
