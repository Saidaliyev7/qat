/** @jsxImportSource qat */
export default function Editor({ initial }: {
    initial?: string;
}): import("qat").QatComponentResult<{
    focus: () => void | undefined;
    getValue: () => string;
}, never>;
