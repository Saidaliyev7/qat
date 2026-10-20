/** @jsxImportSource qat */
import type { QatNode } from 'qat/jsx-runtime';
export default function Card({ title, count, children }: {
    title: string;
    count?: number;
    children?: () => QatNode;
}): import("qat").QatComponentResult<never, never>;
