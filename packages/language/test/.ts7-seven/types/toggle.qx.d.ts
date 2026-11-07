/** @jsxImportSource @qat/core */
export default function Toggle({ value, label }: {
    value: boolean;
    label?: string;
}): import("@qat/core").QatComponentResult<never, {
    'update:value': boolean;
    change: [value: boolean, source: string];
}>;
