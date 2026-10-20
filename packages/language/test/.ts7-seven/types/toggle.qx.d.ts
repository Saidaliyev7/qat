/** @jsxImportSource qat */
export default function Toggle({ value, label }: {
    value: boolean;
    label?: string;
}): import("qat").QatComponentResult<never, {
    'update:value': boolean;
    change: [value: boolean, source: string];
}>;
