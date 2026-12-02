// Types for ga-subject.js (the shared Gershon.AI subject helper, kept identical across repos).
export function clientOf(...keys: Array<string | null | undefined>): string;
export function personOf(label: string | null | undefined): string;
export function gaSubject(tool: string, client: string | null | undefined, what: string, elements?: string | Array<string | null | undefined>): string;
