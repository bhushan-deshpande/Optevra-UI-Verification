// Reuse the local Salesforce CLI cache without exposing session material.
import {spawnSync} from 'node:child_process';

const aliasPattern=/^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const orgPattern=/^00D[A-Za-z0-9]{15}$/;
const soql='SELECT Id, IsSandbox, OrganizationType FROM Organization';
const fail=()=>new Error('Shared CLI authentication could not be verified. Test the alias in Org Connection Manager or use manual auth.');
function sf(args){
  // Windows Salesforce CLI is commonly a .cmd launcher. Only validated aliases and fixed
  // literal arguments reach cmd.exe; quote the fixed query containing spaces.
  const windows=process.platform==='win32';
  const argv=windows?args.map(x=>x===soql?'"'+soql+'"':x):args;
  const result=spawnSync('sf',argv,{shell:windows,encoding:'utf8',timeout:120000,maxBuffer:1024*1024,windowsHide:true});
  if(result.error||result.status!==0)throw fail();
  try{const value=JSON.parse(result.stdout);if(value.status!==0||!value.result)throw fail();return value.result;}catch{throw fail();}
}
function httpsURL(raw){
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.endsWith('.salesforce.com'))throw fail();
  return u;
}
function appOriginAllowed(instance,app){
  const url=new URL(app);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return false;
  const host=instance.hostname;
  return url.hostname===host||(host.endsWith('.my.salesforce.com')&&
      url.hostname===host.replace(/\.my\.salesforce\.com$/,'.lightning.force.com'));
}
export function sharedOrgLogin(alias,orgId,appURL,run=sf){
  if(typeof alias!=='string'||!aliasPattern.test(alias)||typeof orgId!=='string'||!orgPattern.test(orgId))throw fail();
  try{
    const listing=run(['org','list','--json','--skip-connection-status']);
    const rows=Array.isArray(listing)?listing:['nonScratchOrgs','scratchOrgs','orgs'].flatMap(k=>Array.isArray(listing[k])?listing[k]:[]);
    const candidates=rows.filter(r=>r?.alias===alias);
    if(candidates.length!==1||(candidates[0].orgId||candidates[0].id)!==orgId)throw fail();
    const query=run(['data','query','--query',soql,'--target-org',alias,'--json']);
    const record=query.records?.length===1?query.records[0]:null;
    if(record?.Id!==orgId||!(record.IsSandbox===true||(record.IsSandbox===false&&record.OrganizationType==='Developer Edition')))throw fail();
    // org display can contain the token; keep it in process memory, never print or persist it.
    const display=run(['org','display','--target-org',alias,'--json']);
    if((display.id||display.orgId)!==orgId||display.username!==candidates[0].username)throw fail();
    const instance=httpsURL(display.instanceUrl);
    if(!appOriginAllowed(instance,appURL))throw fail();
    const opened=run(['org','open','--target-org',alias,'--url-only','--json']);
    if((opened.orgId&&opened.orgId!==orgId)||(opened.username&&opened.username!==display.username))throw fail();
    const url=httpsURL(opened.url);
    if(url.origin!==instance.origin||url.pathname!=='/secur/frontdoor.jsp'||!url.searchParams.get('sid'))throw fail();
    const ret=url.searchParams.get('retURL');
    if(ret){const dest=new URL(ret,instance);if(dest.origin!==instance.origin)throw fail();}
    return url.href;
  }catch{throw fail();}
}
