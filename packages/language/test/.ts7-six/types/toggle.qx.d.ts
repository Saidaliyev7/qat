/** @jsxImportSource @qatjs/core */
export default function Toggle({ value, label }: {
    value: boolean;
    label?: string;
}): import("@qatjs/core").QatComponentResult<never, {
    'update:value': boolean;
    change: [value: boolean, source: string];
}>;
