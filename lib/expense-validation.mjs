export const categories = ["operations", "facilities", "ministry", "outreach", "staff", "other"];
export const statuses = ["pending", "approved", "rejected", "paid"];
export const financeRoles = ["owner", "administrator", "finance"];
export const isUuid = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function amountToCents(value) {
  if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= 999999999999 ? cents : null;
}
export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export function expenseInput(form) {
  const read = (key) => String(form.get(key) ?? "").trim();
  const vendor = read("vendor"), description = read("description"), category = read("category");
  const amount_cents = amountToCents(read("amount")), incurred_on = read("incurred_on"), reference = read("reference");
  if (!vendor || vendor.length > 120 || !description || description.length > 500 ||
      !categories.includes(category) || amount_cents === null || !validDate(incurred_on) || reference.length > 120) return null;
  return {vendor, description, category, amount_cents, incurred_on, reference: reference || null};
}
export function allowedTransitions(role, status, isCreator) {
  if (status === "pending" && !isCreator && ["owner","administrator"].includes(role)) return ["approved","rejected"];
  if (status === "approved" && financeRoles.includes(role)) return ["paid"];
  return [];
}
