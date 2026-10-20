export type Row = {
    id: number;
    name: string;
};
export type Shape = {
    kind: 'circle';
    r: number;
} | {
    kind: 'square';
    side: number;
};
export type User = {
    name: string;
    email?: string;
};
