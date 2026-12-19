import { isUuid } from "./expense-validation.mjs";
export const RECEIPT_BUCKET = "expense-receipts";
export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;
const mimeExtensions = {"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png"};
const canonicalUuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const receiptName = new RegExp("^"+canonicalUuid+"[.](pdf|jpg|png)$");
export const isReceiptName = name => typeof name === "string" && name.length===40 && receiptName.test(name);
export function receiptPrefix(church,expense) {
  if (!isUuid(church) || church.length!==36 || !isUuid(expense) || expense.length!==36) return null;
  return church.toLowerCase()+"/"+expense.toLowerCase();
}
export function receiptPath(church,expense,name) {
  const prefix = receiptPrefix(church,expense);
  return prefix && isReceiptName(name) ? prefix+"/"+name : null;
}
export function receiptExtension(mime, size, bytes) {
  if (!Object.hasOwn(mimeExtensions,mime) || !Number.isInteger(size) || size<8 || size>MAX_RECEIPT_BYTES || bytes.length<8) return null;
  const starts = signature => signature.every((byte,index)=>bytes[index]===byte);
  const valid = mime==="application/pdf" ? starts([0x25,0x50,0x44,0x46,0x2d]) :
    mime==="image/jpeg" ? starts([0xff,0xd8,0xff]) :
      starts([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  return valid ? mimeExtensions[mime] : null;
}
