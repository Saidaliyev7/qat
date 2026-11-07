/** @jsxImportSource @qatjs/core */
export default function Editor({ initial }: {
    initial?: string;
}): import("@qatjs/core").QatComponentResult<{
    focus: () => void | undefined;
    getValue: () => string;
}, never>;
