import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedOrgLogin} from '../scripts/org-connections.mjs';

const id='00D000000000001AAA', user='qa@example.invalid', alias='qa-sandbox';
const instance='https://qa--dev.sandbox.my.salesforce.com';
const app='https://qa--dev.sandbox.lightning.force.com/lightning/n/Optevra';
const token='synthetic-test-sid';
function mock({type='Sandbox',sandbox=true,actual=id,url=instance+'/secur/frontdoor.jsp?sid='+token,duplicate=false}={}){
 const calls=[];
 const run=args=>{
   calls.push(args);
   if(args[0]==='org'&&args[1]==='list')return {nonScratchOrgs:[{alias,username:user,orgId:id},...(duplicate?[{alias,username:user,orgId:id}]:[])]};
   if(args[0]==='data')return {records:[{Id:actual,IsSandbox:sandbox,OrganizationType:type}]};
   if(args[1]==='display')return {id,username:user,instanceUrl:instance,accessToken:token};
   if(args[1]==='open')return {orgId:id,username:user,url};
   throw Error(token);
 };
 return {calls,run};
}
test('same account alias reuses a verified sandbox session without returning credential data except navigation URL',()=>{
 const m=mock();assert.equal(sharedOrgLogin(alias,id,app,m.run),instance+'/secur/frontdoor.jsp?sid='+token);
 assert.equal(m.calls.length,4);
});
test('blocks production and different org identity before opening',()=>{
 for(const opts of [{sandbox:false,type:'Enterprise Edition'},{actual:'00D000000000002AAA'},{duplicate:true}]){
   const m=mock(opts);assert.throws(()=>sharedOrgLogin(alias,id,app,m.run),/could not be verified/);assert.ok(!m.calls.some(a=>a[1]==='open'));
 }
});
test('rejects wrong app origin, shell injection alias and untrusted frontdoor',()=>{
 const m=mock();assert.throws(()=>sharedOrgLogin('qa&echo',id,app,m.run));assert.equal(m.calls.length,0);
 assert.throws(()=>sharedOrgLogin(alias,id,'https://other.lightning.force.com',mock().run));
 for(const url of ['https://evil.invalid/secur/frontdoor.jsp?sid='+token,instance+'/other?sid='+token,instance+'/secur/frontdoor.jsp?sid='+token+'&retURL=https://evil.invalid']){
  assert.throws(()=>sharedOrgLogin(alias,id,app,mock({url}).run),e=>!e.message.includes(token));
 }
});
test('allows verified Developer Edition but not unknown classification',()=>{
 assert.ok(sharedOrgLogin(alias,id,app,mock({sandbox:false,type:'Developer Edition'}).run));
 assert.throws(()=>sharedOrgLogin(alias,id,app,mock({sandbox:false,type:null}).run));
});
