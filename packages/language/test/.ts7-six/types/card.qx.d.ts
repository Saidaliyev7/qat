/** @jsxImportSource @qatjs/core */
import type { QatNode } from '@qatjs/core/jsx-runtime';
export default function Card({ title, count, children }: {
    title: string;
    count?: number;
    children?: () => QatNode;
}): import("@qatjs/core").QatComponentResult<never, never>;
