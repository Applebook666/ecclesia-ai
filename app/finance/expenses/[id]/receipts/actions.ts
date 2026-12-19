"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { expenseContext } from "../../context";
import { MAX_RECEIPT_BYTES, RECEIPT_BUCKET, receiptExtension, receiptPath } from "@/lib/expense-receipts.mjs";
import { isUuid } from "@/lib/expense-validation.mjs";

export async function uploadReceipt(form: FormData) {
  const church = String(form.get("church") ?? "");
  const id = String(form.get("expense_id") ?? "");
  if (!isUuid(church) || !isUuid(id)) redirect("/finance/expenses");
  const route = "/finance/expenses/"+id+"/receipts";
  const finish = (kind:"error"|"message",value:string):never => redirect(route+"?"+new URLSearchParams({church,[kind]:value}));
  const {s,user,membership} = await expenseContext(church);
  const {data:expense,error:readError} = await s.from("expenses").select("id,status,created_by")
    .eq("church_id",membership.church_id).eq("id",id).maybeSingle();
  if (readError || !expense || expense.created_by!==user.id || expense.status!=="pending")
    finish("error","Only the original submitter may add receipts while an expense is pending.");
  const file = form.get("receipt");
  if (!(file instanceof File) || file.size<8 || file.size>MAX_RECEIPT_BYTES)
    return finish("error","Choose a PDF, JPEG or PNG file, up to 3 MiB.");
  const extension = receiptExtension(file.type,file.size,new Uint8Array(await file.slice(0,8).arrayBuffer()));
  if (!extension) return finish("error","File contents do not match a supported receipt format.");
  const path = receiptPath(membership.church_id,id,randomUUID()+"."+extension);
  if (!path) return finish("error","Invalid receipt location.");
  // User-scoped storage access; never use a service key, overwrite or public URL.
  const {error} = await s.storage.from(RECEIPT_BUCKET).upload(path,file,{contentType:file.type,upsert:false});
  if (error) return finish("error","Receipt could not be stored. Confirm the expense is still pending and try again.");
  revalidatePath(route);
  finish("message","Receipt attached.");
}
