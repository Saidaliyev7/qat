/** @jsxImportSource @qat/core */
import type { QatNode } from '@qat/core/jsx-runtime';
export default function Card({ title, count, children }: {
    title: string;
    count?: number;
    children?: () => QatNode;
}): import("@qat/core").QatComponentResult<never, never>;
