export const categories: readonly string[];
export const statuses: readonly string[];
export const financeRoles: readonly string[];
export function isUuid(value: unknown): value is string;
export function amountToCents(value: string): number | null;
export function validDate(value: string): boolean;
export function expenseInput(form: FormData): {vendor:string;description:string;category:string;amount_cents:number;incurred_on:string;reference:string|null}|null;
export function allowedTransitions(role:string,status:string,isCreator:boolean): string[];
