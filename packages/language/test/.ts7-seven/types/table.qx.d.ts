/** @jsxImportSource qat */
import type { QatNode } from 'qat/jsx-runtime';
import type { Row } from './types';
export default function Table({ rows, children }: {
    rows: Row[];
    children: (row: Row) => QatNode;
}): import("qat").QatComponentResult<never, never>;
