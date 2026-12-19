import { test } from "node:test";
import assert from "node:assert/strict";
import { amountToCents, validDate, expenseInput, allowedTransitions } from "../lib/expense-validation.mjs";

test("amounts preserve cents and reject invalid, negative, fractional and overflow input",()=>{
  for (const [value,cents] of [["0.01",1],["12.3",1230],["9999999999.99",999999999999],["19.99",1999]]) assert.equal(amountToCents(value),cents);
  for (const value of ["0","-1","1.001","1e3","Infinity","NaN","10000000000","1,000","01",""]) assert.equal(amountToCents(value),null,value);
});
test("calendar dates reject normalization",()=>{
  for (const value of ["2024-02-29","2026-12-14"]) assert.equal(validDate(value),true);
  for (const value of ["2026-02-29","2026-04-31","0000-01-01","2026-13-01","2026-1-1"]) assert.equal(validDate(value),false);
});
test("expense input trims valid values and rejects invalid category or missing fields",()=>{
  const form=new FormData();
  for(const [k,v] of Object.entries({vendor:" Office Supply ",description:"Paper",category:"operations",amount:"12.25",incurred_on:"2026-12-14",reference:" "})) form.set(k,v);
  assert.deepEqual(expenseInput(form),{vendor:"Office Supply",description:"Paper",category:"operations",amount_cents:1225,incurred_on:"2026-12-14",reference:null});
  form.set("category","fake"); assert.equal(expenseInput(form),null);
  form.set("category","operations"); form.delete("vendor"); assert.equal(expenseInput(form),null);
});
test("approval UI separates submitter, approver and payment roles",()=>{
  assert.deepEqual(allowedTransitions("owner","pending",true),[]);
  assert.deepEqual(allowedTransitions("administrator","pending",false),["approved","rejected"]);
  assert.deepEqual(allowedTransitions("finance","pending",false),[]);
  assert.deepEqual(allowedTransitions("finance","approved",true),["paid"]);
  for(const role of ["pastor","staff","volunteer"]) assert.deepEqual(allowedTransitions(role,"approved",false),[]);
  for(const status of ["paid","rejected"]) assert.deepEqual(allowedTransitions("owner",status,false),[]);
});
