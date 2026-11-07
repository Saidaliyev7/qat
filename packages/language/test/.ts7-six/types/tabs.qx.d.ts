/** @jsxImportSource @qat/core */
import type { QatNode } from '@qat/core/jsx-runtime';
declare function Tabs({ children }: {
    children?: () => QatNode;
}): import("@qat/core").QatComponentResult<never, never>;
declare namespace Tabs {
    var Tab: ({ label }: {
        label: string;
    }) => import("@qat/core").QatComponentResult<never, never>;
}
export default Tabs;
