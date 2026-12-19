import { expenseContext } from "../../../context";
import { isUuid } from "@/lib/expense-validation.mjs";
import { MAX_RECEIPT_BYTES, RECEIPT_BUCKET, receiptPath } from "@/lib/expense-receipts.mjs";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  const query=new URL(request.url).searchParams;
  const church=query.get("church"), file=query.get("file");
  const path=church&&file?receiptPath(church,id,file):null;
  if (!isUuid(church)||!path||!file) return new Response("Receipt unavailable",{status:404,headers});
  const {s,membership}=await expenseContext(church);
  const {data:expense,error:readError}=await s.from("expenses").select("id")
    .eq("church_id",membership.church_id).eq("id",id).maybeSingle();
  if(readError||!expense) return new Response("Receipt unavailable",{status:404,headers});
  const {data,error}=await s.storage.from(RECEIPT_BUCKET).download(path);
  if(error||!data||data.size>MAX_RECEIPT_BYTES) return new Response("Receipt unavailable",{status:404,headers});
  // Always send as attachment: never render untrusted documents inline.
  return new Response(data,{headers:{...headers,"Content-Type":"application/octet-stream",
    "Content-Disposition":'attachment; filename="receipt-'+file+'"',"Content-Length":String(data.size)}});
}
