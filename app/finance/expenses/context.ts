import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { financeRoles, isUuid } from "@/lib/expense-validation.mjs";

export async function expenseContext(churchId?: string) {
  const s = await createClient();
  const {data:{user}, error:authError} = await s.auth.getUser();
  if (authError || !user) redirect("/login");
  const {data, error} = await s.from("church_memberships")
    .select("church_id,role,churches(name)").eq("user_id",user.id).eq("status","active").order("church_id");
  if (error) throw new Error("Unable to verify financial permissions.");
  const memberships = (data ?? []).filter(m => financeRoles.includes(m.role));
  const membership = churchId === undefined ? memberships[0] : memberships.find(m => m.church_id === churchId);
  if (!membership || !isUuid(membership.church_id)) redirect("/command-center");
  return {s,user,membership,memberships};
}
