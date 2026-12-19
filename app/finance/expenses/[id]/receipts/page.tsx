import Link from "next/link";
import { notFound } from "next/navigation";
import { expenseContext } from "../../context";
import { uploadReceipt } from "./actions";
import { isUuid } from "@/lib/expense-validation.mjs";
import { isReceiptName, receiptPrefix, RECEIPT_BUCKET } from "@/lib/expense-receipts.mjs";

export default async function Receipts({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{church?:string;page?:string;error?:string;message?:string}>}) {
  const {id} = await params;
  const p = await searchParams;
  if (!isUuid(id) || !isUuid(p.church)) notFound();
  const {s,user,membership} = await expenseContext(p.church);
  const church=membership.church_id;
  const {data:expense,error}=await s.from("expenses").select("id,vendor,status,created_by,amount_cents,incurred_on")
    .eq("church_id",church).eq("id",id).maybeSingle();
  if (error) throw new Error("Expense could not be verified.");
  if (!expense) notFound();
  const prefix=receiptPrefix(church,id);
  if (!prefix) notFound();
  const page=/^\d{1,5}$/.test(p.page??"")?Math.max(1,Number(p.page)):1;
  const limit=20;
  const {data,error:listError}=await s.storage.from(RECEIPT_BUCKET).list(prefix,{limit:limit+1,offset:(page-1)*limit,sortBy:{column:"name",order:"asc"}});
  const files=(data??[]).slice(0,limit).filter(file=>file.id&&isReceiptName(file.name));
  const route="/finance/expenses/"+id+"/receipts";
  const href=(n:number)=>route+"?"+new URLSearchParams({church,page:String(n)});
  const back="/finance/expenses?"+new URLSearchParams({church});
  const canUpload=!listError&&expense.status==="pending"&&expense.created_by===user.id;
  return <main className="min-h-screen bg-[#f4f5f2] text-[#1d2923]">
    <header className="bg-[#13271f] px-6 py-5 text-white"><div className="mx-auto flex max-w-5xl justify-between"><Link href="/command-center" className="font-bold">✦ ECCLESIA AI</Link><Link href={back}>Expenses</Link></div></header>
    <div className="mx-auto max-w-5xl p-5 sm:p-10">
      <Link href={back} className="text-sm underline">← Back to expenses</Link>
      <h1 className="mt-4 text-3xl font-semibold">Receipts &amp; invoices</h1>
      <p className="mt-2 text-sm text-[#69736c]">{expense.vendor} · {expense.incurred_on} · {new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(expense.amount_cents)/100)} · <span className="capitalize">{expense.status}</span></p>
      {(p.error||p.message)&&<p role={p.error?"alert":"status"} className={`mt-4 rounded-lg p-3 text-sm ${p.error?"bg-red-100 text-red-900":"bg-emerald-100 text-emerald-900"}`}>{p.error??p.message}</p>}
      {listError?<p role="alert" className="mt-6 rounded-xl bg-amber-50 p-5 text-amber-900">Receipt storage could not be verified. Contact your administrator before uploading.</p>:<div className="mt-6 grid gap-5 md:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-2xl border border-[#e0e3de] bg-white p-5"><h2 className="text-xl font-semibold">Attached evidence</h2>
          {files.length===0?<p className="mt-5 text-sm text-[#69736c]">No receipts on this page.</p>:<ul className="mt-3 divide-y">{files.map((file,i)=><li key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div><p className="font-medium">Receipt {(page-1)*limit+i+1} · {file.name.split(".").at(-1)?.toUpperCase()}</p><p className="text-xs text-[#69736c]">{file.created_at?new Date(file.created_at).toLocaleString("en-US",{timeZone:"UTC"})+" UTC":""}</p></div>
            <a href={route+"/download?"+new URLSearchParams({church,file:file.name})} className="rounded-lg border px-3 py-2 text-sm font-semibold">Download</a>
          </li>)}</ul>}
          <nav aria-label="Receipt pages" className="mt-4 flex justify-between text-sm">{page>1?<Link href={href(page-1)} className="underline">Previous</Link>:<span/>}{(data?.length??0)>limit&&<Link href={href(page+1)} className="underline">Next</Link>}</nav>
        </section>
        <aside className="self-start rounded-2xl border border-[#e0e3de] bg-white p-5"><h2 className="text-xl font-semibold">Attach evidence</h2>
          {canUpload?<form action={uploadReceipt} className="mt-4 space-y-3"><input type="hidden" name="church" value={church}/><input type="hidden" name="expense_id" value={id}/>
            <label className="block text-sm">Receipt file<input className="mt-2 w-full rounded-lg border p-2 text-sm" type="file" name="receipt" required accept="application/pdf,image/jpeg,image/png"/></label>
            <p className="text-xs text-[#69736c]">PDF, JPEG or PNG, up to 3 MiB. Attach files before the expense is reviewed.</p>
            <button className="w-full rounded-lg bg-[#173329] px-4 py-2.5 text-sm font-semibold text-white">Upload receipt</button>
          </form>:<p className="mt-3 text-sm text-[#69736c]">Only the original submitter can attach evidence while the expense is pending.</p>}
          <p className="mt-4 text-xs text-[#69736c]">Documents are private to authorized finance users. Uploaded evidence cannot be replaced or deleted in the app. Attach only documents you have permission to share.</p>
        </aside>
      </div>}
    </div>
  </main>;
}
