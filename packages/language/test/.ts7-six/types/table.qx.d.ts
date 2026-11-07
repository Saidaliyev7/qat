/** @jsxImportSource @qatjs/core */
import type { QatNode } from '@qatjs/core/jsx-runtime';
import type { Row } from './types';
export default function Table({ rows, children }: {
    rows: Row[];
    children: (row: Row) => QatNode;
}): import("@qatjs/core").QatComponentResult<never, never>;
