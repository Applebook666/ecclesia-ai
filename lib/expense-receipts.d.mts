export const RECEIPT_BUCKET: string;
export const MAX_RECEIPT_BYTES: number;
export function isReceiptName(name:unknown): name is string;
export function receiptPrefix(church:string,expense:string): string|null;
export function receiptPath(church:string,expense:string,name:string): string|null;
export function receiptExtension(mime:string,size:number,bytes:Uint8Array): string|null;
