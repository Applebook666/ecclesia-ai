"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { allowedTransitions, expenseInput, isUuid } from "@/lib/expense-validation.mjs";
import { expenseContext } from "./context";

const route = "/finance/expenses";
function finish(church:string, kind:"error"|"message", message:string):never {
  redirect(route + "?" + new URLSearchParams({church,[kind]:message}));
}
export async function recordExpense(form:FormData) {
  const church = String(form.get("church") ?? "");
  if (!isUuid(church)) redirect(route);
  const {s,membership} = await expenseContext(church);
  const input = expenseInput(form);
  if (!input) finish(church,"error","Enter valid expense details, a positive USD amount and a calendar date.");
  const {error} = await s.from("expenses").insert({...input,church_id:membership.church_id});
  if (error) finish(church,"error","Expense could not be recorded. No change was saved.");
  revalidatePath(route);
  finish(church,"message","Expense recorded and awaiting independent approval.");
}
export async function transitionExpense(form:FormData) {
  const church = String(form.get("church") ?? "");
  if (!isUuid(church)) redirect(route);
  const {s,user,membership} = await expenseContext(church);
  const id = String(form.get("expense_id") ?? "");
  const next = String(form.get("next_status") ?? "");
  const note = String(form.get("note") ?? "").trim();
  const expected = String(form.get("expected_status") ?? "");
  if (!isUuid(id) || note.length > 500 || (["rejected","paid"].includes(next) && !note))
    finish(church,"error","Provide a valid action and required reason or payment reference.");
  const {data:expense,error:readError} = await s.from("expenses").select("id,created_by,status")
    .eq("id",id).eq("church_id",membership.church_id).maybeSingle();
  if (readError || !expense || expense.status !== expected ||
      !allowedTransitions(membership.role,expense.status,expense.created_by===user.id).includes(next))
    finish(church,"error","Expense not available for this action. Refresh and check your permissions.");
  // The expected-state predicate prevents concurrent/replayed actions; DB trigger enforces authorization.
  const {data,error} = await s.from("expenses").update({status:next,decision_note:note||null})
    .eq("church_id",membership.church_id).eq("id",id).eq("status",expected).select("id").maybeSingle();
  if (error || !data) finish(church,"error","Expense action was rejected or the status changed. Refresh and try again.");
  revalidatePath(route);
  finish(church,"message","Expense status updated with audit history.");
}
