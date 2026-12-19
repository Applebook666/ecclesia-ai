import Link from "next/link";
import { allowedTransitions, categories, statuses } from "@/lib/expense-validation.mjs";
import { expenseContext } from "./context";
import { recordExpense, transitionExpense } from "./actions";

const field = "w-full rounded-lg border border-[#d9dfd9] bg-white px-3 py-2.5 text-sm";
const button = "rounded-lg bg-[#173329] px-4 py-2.5 text-sm font-semibold text-white";
const panel = "rounded-2xl border border-[#e0e3de] bg-white p-5";
const money = (cents:number) => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const statusStyle:Record<string,string> = {pending:"bg-amber-100 text-amber-900",approved:"bg-blue-100 text-blue-900",rejected:"bg-red-100 text-red-900",paid:"bg-emerald-100 text-emerald-900"};
const labels:Record<string,string> = {approved:"Approve",rejected:"Reject",paid:"Record payment"};

export default async function Expenses({searchParams}:{searchParams:Promise<{church?:string;status?:string;page?:string;error?:string;message?:string}>}) {
  const p = await searchParams;
  const {s,user,membership,memberships} = await expenseContext(p.church);
  const church = membership.church_id;
  const status = statuses.includes(p.status??"") ? p.status! : "all";
  const page = /^\d{1,5}$/.test(p.page??"") ? Math.max(1,Number(p.page)) : 1;
  const size = 25;
  const href = (filter:string,n=1) => "/finance/expenses?"+new URLSearchParams({church,status:filter,page:String(n)});
  let query = s.from("expenses").select("id,vendor,description,category,amount_cents,incurred_on,reference,status,created_by",{count:"exact"}).eq("church_id",church);
  if (status !== "all") query = query.eq("status",status);
  const result = await query.order("incurred_on",{ascending:false}).order("id").range((page-1)*size,page*size-1);
  const counts = await Promise.all(statuses.map(value=>s.from("expenses").select("id",{count:"exact",head:true}).eq("church_id",church).eq("status",value)));
  const rows = result.data ?? [];
  const history = rows.length ? await s.from("expense_events").select("id,expense_id,actor_id,from_status,to_status,note,created_at")
    .eq("church_id",church).in("expense_id",rows.map(row=>row.id)).order("created_at").order("id") : {data:[],error:null};
  const unavailable = Boolean(result.error || history.error || counts.some(c=>c.error || c.count===null) || result.count===null);
  return <main className="min-h-screen bg-[#f4f5f2] text-[#1d2923]">
    <header className="bg-[#13271f] px-6 py-5 text-white"><div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-3">
      <Link href="/command-center" className="font-bold">✦ ECCLESIA AI</Link>
      <nav className="flex gap-4 text-sm"><Link href="/giving">Giving</Link><Link href="/command-center">Command Center</Link></nav>
    </div></header>
    <div className="mx-auto max-w-7xl p-5 sm:p-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm text-[#69736c]">Finance</p><h1 className="text-4xl font-semibold">Expenses</h1><p className="mt-2 text-sm text-[#69736c]">Record expenses, review approvals and track manual payments.</p></div>
        <form className="flex items-end gap-2"><label className="text-sm">Church<select name="church" defaultValue={church} className={field}>{memberships.map(m=>{
          const relation=m.churches as unknown as {name:string}|{name:string}[]|null;
          return <option key={m.church_id} value={m.church_id}>{(Array.isArray(relation)?relation[0]?.name:relation?.name)??m.church_id}</option>;
        })}</select></label><button className={button}>Switch</button></form>
      </div>
      {(p.error||p.message)&&<p role={p.error?"alert":"status"} className={`mt-4 rounded-lg p-3 text-sm ${p.error?"bg-red-100 text-red-900":"bg-emerald-100 text-emerald-900"}`}>{p.error??p.message}</p>}
      {unavailable ? <div role="alert" className="mt-6 rounded-xl bg-amber-50 p-5 text-amber-900">Expense data could not be verified. The database migration may not yet be installed, or access may be unavailable. Recording and reviews are disabled; contact your administrator.</div> : <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{statuses.map((value,i)=><Link key={value} href={href(value)} className={panel}>
        <p className="text-sm capitalize text-[#69736c]">{value}</p><strong className="mt-1 block text-3xl">{counts[i].count}</strong></Link>)}</div>
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Expense register</h2>
            <nav aria-label="Expense status filter" className="flex flex-wrap gap-1">{["all",...statuses].map(value=><Link key={value} href={href(value)} aria-current={status===value?"page":undefined} className={`rounded-lg px-2 py-1 text-sm capitalize ${status===value?"bg-[#173329] text-white":"bg-[#f4f5f2]"}`}>{value}</Link>)}</nav></div>
          <p className="mt-2 text-xs text-[#69736c]">{result.count} matching records · Page {page} · Shown total {money(rows.reduce((sum,row)=>sum+Number(row.amount_cents),0))}</p>
          <div className="mt-4 divide-y divide-[#e0e3de]">
          {rows.map(row=>{
            const transitions=allowedTransitions(membership.role,row.status,row.created_by===user.id);
            const events=(history.data??[]).filter(event=>event.expense_id===row.id);
            return <article key={row.id} className="py-4">
              <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-semibold">{row.vendor}</h3><p className="text-sm text-[#69736c]">{row.incurred_on} · <span className="capitalize">{row.category}</span>{row.reference?" · Ref: "+row.reference:""}</p></div><div className="text-right"><strong className="block text-lg">{money(Number(row.amount_cents))}</strong><span className={`rounded-full px-2 py-1 text-xs capitalize ${statusStyle[row.status]}`}>{row.status}</span></div></div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{row.description}</p>
              <Link href={`/finance/expenses/${row.id}/receipts?${new URLSearchParams({church})}`} className="mt-2 inline-block text-sm font-medium underline">Receipts &amp; invoices</Link>
              {row.status==="pending"&&row.created_by===user.id&&<p className="mt-2 text-xs text-[#69736c]">Another owner or administrator must review this expense.</p>}
              {transitions.length>0&&<form action={transitionExpense} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="church" value={church}/><input type="hidden" name="expense_id" value={row.id}/><input type="hidden" name="expected_status" value={row.status}/>
                <label className="text-xs">Action<select name="next_status" className={field}>{transitions.map(value=><option key={value} value={value}>{labels[value]}</option>)}</select></label>
                <label className="min-w-40 flex-1 text-xs">Note (required for rejection/payment)<input name="note" maxLength={500} required={row.status==="approved"} className={field}/></label><button className={button}>Save action</button>
              </form>}
              <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Audit history ({events.length})</summary><ol className="mt-2 space-y-2 border-l pl-3 text-xs text-[#69736c]">{events.map(event=><li key={event.id}><b className="capitalize">{event.to_status}</b> · {new Date(event.created_at).toISOString().slice(0,19).replace("T"," ")} UTC · {event.actor_id===user.id?"You":event.actor_id}{event.note&&<p className="break-words">{event.note}</p>}</li>)}</ol></details>
            </article>;
          })}
          {!rows.length&&<p className="py-10 text-center text-[#69736c]">No expenses match this filter.</p>}
          </div>
          <nav aria-label="Expense pages" className="mt-4 flex justify-between text-sm">{page>1?<Link href={href(status,page-1)} className="underline">Previous</Link>:<span/>}{(result.count??0)>page*size&&<Link href={href(status,page+1)} className="underline">Next</Link>}</nav>
        </section>
        <aside className={panel}><h2 className="text-xl font-semibold">Record expense</h2><p className="mt-1 text-xs text-[#69736c]">USD only. Records cannot be edited or deleted; rejected entries remain in the history.</p>
          <form action={recordExpense} className="mt-4 space-y-3">
            <input type="hidden" name="church" value={church}/>
            <label className="block text-sm">Vendor<input name="vendor" required maxLength={120} className={field}/></label>
            <label className="block text-sm">Description<textarea name="description" required maxLength={500} rows={3} className={field}/></label>
            <label className="block text-sm">Category<select name="category" required className={field}><option value="">Choose category</option>{categories.map(value=><option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select></label>
            <label className="block text-sm">Amount (USD)<input name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" required className={field}/></label>
            <label className="block text-sm">Expense date<input type="date" name="incurred_on" required className={field}/></label>
            <label className="block text-sm">Invoice / reference (optional)<input name="reference" maxLength={120} className={field}/></label>
            <button className={button+" w-full"}>Submit for approval</button>
          </form><p className="mt-4 text-xs text-[#69736c]">Recording a payment does not transfer money. It documents a payment made outside ECCLESIA.</p>
        </aside>
      </div></>}
    </div>
  </main>;
}
