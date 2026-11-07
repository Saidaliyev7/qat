/** @jsxImportSource @qat/core */
import type { QatNode } from '@qat/core/jsx-runtime';
import type { Row } from './types';
export default function Table({ rows, children }: {
    rows: Row[];
    children: (row: Row) => QatNode;
}): import("@qat/core").QatComponentResult<never, never>;
