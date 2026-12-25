import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("../lib/fix/cli.js", import.meta.url), "utf8");
let body = source.slice(source.indexOf("const MAX_ASKED"), source.indexOf("async function confirmAll"));
body = body.replace('const { loadSession } = await import("../account-store.js");', 'const loadSession = () => ({username:"buyer",token:"fixture"});')
  .replace('const { callApi } = await import("../account-api.js");', "");
const claims = Array.from({length:12},(_,n)=>String(n).padStart(64,"a"));
async function lookup({paid, answers=[], fail, list=claims}={}) {
  const asked=[], messages=[], prompts=[];
  const ctx={purchaseClaims:()=>({claims:list,recovered:false}),console:{error:s=>messages.push(s)},
    process:{stdin:{}},readResponse:async()=>{prompts.push(true);return answers.shift()??""},
    callApi:async(_,data)=>{
      asked.push(data.claimDigest);
      const error=fail?.(data.claimDigest,asked.length);
      if(error)throw Object.assign(Error("try later"),typeof error==="number"?{status:error}:error);
      if(data.claimDigest===paid)return {grant:"fixture-grant"};
      throw Object.assign(Error("none"),{status:404});
    }};
  vm.runInNewContext(body+";globalThis.lookup=purchasedGrant;",ctx);
  const result=await ctx.lookup(".",{},true);
  return {asked,messages,prompts,result};
}
test("older paid previews remain reachable through explicitly continued bounded pages",async()=>{
  const r=await lookup({paid:claims[10],answers:["more"]});
  assert.equal(r.result.grant,"fixture-grant");
  assert.equal(r.prompts.length,1);
  assert.equal(r.asked.length,12);
});
test("stopping a partial purchase search never claims no purchase exists",async()=>{
  const r=await lookup({paid:claims[10]});
  assert.equal(r.asked.length,10);
  assert.equal(r.result.cancelled,true);
  assert.ok(r.messages.some(m=>m.includes("stopped")));
  assert.ok(!r.messages.some(m=>m.includes("No purchase")));
});
test("an activation code entered at continuation is retained",async()=>{
  const r=await lookup({answers:["pasted-code"]});
  assert.equal(r.result.grant,"pasted-code");assert.equal(r.asked.length,10);
});
test("one transient failure retries and reaches a later paid candidate",async()=>{
  const r=await lookup({paid:claims[1],fail:(_,n)=>n===1?503:null});
  assert.equal(r.result.grant,"fixture-grant");assert.equal(r.asked.length,3);
});
test("repeated provider failures are bounded and say lookup is incomplete",async()=>{
  const r=await lookup({fail:()=>503});
  assert.equal(r.asked.length,6);
  assert.ok(r.messages.some(m=>m.includes("incomplete")));
  assert.ok(!r.messages.some(m=>m.includes("No purchase")));
});
test("expired sessions and rate limits stop without retrying",async()=>{
  for(const status of [401,403,429]){
    const r=await lookup({fail:()=>status});
    assert.equal(r.asked.length,1);
    assert.ok(r.messages.some(m=>m.includes("incomplete")));
  }
});
test("an empty completed search reports no purchase",async()=>{
  const r=await lookup({list:[]});assert.ok(r.messages.some(m=>m.includes("No purchase")));
});

test("pending orders do not hide a later payment or trigger retries",async()=>{
  const r=await lookup({paid:claims[4],fail:(_,n)=>n<5?409:null});
  assert.equal(r.asked.length,5);
  assert.equal(r.result.grant,"fixture-grant");
});
test("a missing route is not proof of a missing order",async()=>{
  for (const code of ["not_found","order_not_found"]) {
    const r=await lookup({list:claims.slice(0,1),fail:()=>({status:404,code})});
    assert.equal(r.asked.length,1);
    assert.equal(r.messages.some(m=>m.includes("No purchase")),code==="order_not_found");
    assert.equal(r.messages.some(m=>m.includes("incomplete")),code==="not_found");
  }
});
