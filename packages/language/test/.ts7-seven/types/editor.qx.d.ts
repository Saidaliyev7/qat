/** @jsxImportSource @qat/core */
export default function Editor({ initial }: {
    initial?: string;
}): import("@qat/core").QatComponentResult<{
    focus: () => void | undefined;
    getValue: () => string;
}, never>;
