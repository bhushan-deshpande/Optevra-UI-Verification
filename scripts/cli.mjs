import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {spawnSync} from 'node:child_process';
import {PNG} from 'pngjs';
import {config,hash,read,write,exists,within,originAllowed,parseArgs,preflight,slug} from './core.mjs';
import {execute,launch,ready} from './runner.mjs';
import {demo} from './demo.mjs';
import {correlate} from './correlate.mjs';
import {sharedOrgLogin} from './org-connections.mjs';
const prompt=async text=>{const rl=readline.createInterface({input:process.stdin,output:process.stdout});try{return await rl.question(text);}finally{rl.close();}};
const arg=(a,k)=>{if(typeof a[k]!=='string'||!a[k])throw Error('--'+k+' is required');return a[k];};
const print=({run,dir})=>{console.log(run.status+' | '+run.executed+' executed / '+run.passed+' passed | '+run.findings.length+' findings');console.log('Report: '+path.join(dir,'index.html'));if(run.status!=='PASS')process.exitCode=1;};

async function setup(c) {
 const s=c.settings,url=(await prompt('Exact deployed Optevra development app URL: ')).trim(),origin=new URL(url).origin;
 if(!url.startsWith('https://'))throw Error('HTTPS URL required');
 const name=(await prompt('Exact authenticated Optevra heading (visible only after login): ')).trim();
 if(!name)throw Error('A specific authenticated heading is required');
 if(await prompt('Confirm this is non-production (type NON-PRODUCTION): ')!=='NON-PRODUCTION')throw Error('Environment not confirmed');
 write('config/local.json',{...s,url,allowedOrigins:[origin],authReady:{role:'heading',name}});
 console.log('Local configuration created. Review allowed origins before authenticating; add the actual post-login Lightning origin if different.');
}
async function contract(c,a) {
 const screen=slug(arg(a,'screen')),state=slug(arg(a,'state')),s=c.screens.find(x=>x.id===screen),st=s?.states.find(x=>x.id===state);
 if(!st)throw Error('Unknown screen/state');
 const route=(await prompt('Verified deployed relative route: ')).trim(),heading=(await prompt('Exact screen-ready heading: ')).trim(),testId=(await prompt('Stable test ID of a required component for this state: ')).trim(),fixture=(await prompt('Verified dedicated read-only fixture ID: ')).trim();
 if(!route.startsWith('/')||route.startsWith('//')||!heading||!testId||!fixture)throw Error('All fields required');
 if(await prompt('Confirm fixture and selector were checked (type VERIFIED): ')!=='VERIFIED')throw Error('Not verified');
 const proposed=structuredClone(s);proposed.enabled=true;proposed.path=route;proposed.ready={role:'heading',name:heading};
 const selected=proposed.states.find(x=>x.id===state);selected.configured=true;selected.fixture=fixture;selected.checks=[{id:screen+'-'+state+'-required',locator:{testId},assert:'visible'}];
 const local=exists('config/screens.local.json')?read('config/screens.local.json'):[];const idx=local.findIndex(x=>x.id===screen);if(idx>=0)local[idx]=proposed;else local.push(proposed);write('config/screens.local.json',local);
 const settings=c.settings;settings.fixtures=(settings.fixtures||[]).filter(x=>x.id!==fixture);settings.fixtures.push({id:fixture,verified:true});write('config/local.json',settings);
 console.log('Initial state candidate saved. Add state-specific behaviour/geometry checks prior to sign-off.');
}

async function auth(c,a) {
  const s=c.settings;if(!originAllowed(s.url,s)||!['development','sandbox'].includes(s.environment)||!s.authReady)throw Error('Configure exact development/sandbox origins and authenticated app-ready locator');
  const browser=await launch(s,false);
  try{
    const ctx=await browser.newContext(),page=await ctx.newPage();
    if(a.org||a['org-id']){
      if(!a.org||!a['org-id'])throw Error('Use both --org and --org-id for shared CLI authentication');
      if(process.env.DEBUG||process.env.PWDEBUG)throw Error('Disable browser debug logging before shared authentication');
      const session=sharedOrgLogin(arg(a,'org'),arg(a,'org-id'),s.url);
      // The Salesforce frontdoor URL carries session material; do not trace or print it.
      try{await page.goto(session,{waitUntil:'domcontentloaded'});await page.goto(s.url,{waitUntil:'domcontentloaded'});}
      catch{throw Error('Shared browser sign-in failed; test the alias or use manual auth.');}
      console.log('Shared CLI alias used. Confirm the actual Optevra app and authorized non-production org.');
      if(await prompt('Type NON-PRODUCTION to confirm the app and org: ')!=='NON-PRODUCTION')throw Error('Environment not confirmed');
    }else{
      await page.goto(s.url,{waitUntil:'domcontentloaded'});
      console.log('Sign in interactively, complete MFA and navigate to Optevra. Do not share credentials.');
      await prompt('After the Optevra app is visible, press Enter: ');
    }
    await ready(page,s,null);
    const dest=within('.auth',path.relative('.auth',s.authState));fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
    await ctx.storageState({path:dest,indexedDB:true});fs.chmodSync(dest,0o600);console.log('Session saved locally; never commit or upload it.');
  }finally{await browser.close();}
}
async function discover(c) {
 const s=c.settings;if(!originAllowed(s.url,s)||!exists(s.authState))throw Error('Configure environment and authenticate first');
 const b=await launch(s);
 try{const ctx=await b.newContext({storageState:s.authState}),page=await ctx.newPage();await page.goto(s.url);await ready(page,s,null);const candidates=await page.getByRole('heading').allTextContents();const links=await page.getByRole('link').evaluateAll(ls=>ls.map(l=>({label:(l.textContent||'').trim(),href:l.getAttribute('href')})).filter(l=>l.label&&l.href?.startsWith('/lightning/')));fs.mkdirSync('reports/discovery',{recursive:true,mode:0o700});write('reports/discovery/candidates.json',{headings:candidates,links});console.log('Review reports/discovery/candidates.json; candidate routes are not auto-approved.');}finally{await b.close();}
}
function pdf(a) {
  const input=arg(a,'input'),page=Number(arg(a,'page')),crop=arg(a,'crop').split(',').map(Number);
  if(!Number.isInteger(page)||page<1||crop.length!==4||crop.some(v=>!Number.isInteger(v)||v<0)||crop[2]<1||crop[3]<1)throw Error('Use --crop x,y,width,height in pixels at 96 DPI');
  const id=slug(arg(a,'id')),out=within('baselines/design',id+'.png');fs.mkdirSync(path.dirname(out),{recursive:true});
  if(exists(out))throw Error('Refusing to overwrite an existing baseline candidate');
  const [x,y,w,h]=crop,prefix=out.slice(0,-4);
  const r=spawnSync('pdftoppm',['-f',String(page),'-l',String(page),'-r','96','-x',String(x),'-y',String(y),'-W',String(w),'-H',String(h),'-singlefile','-png',input,prefix],{encoding:'utf8'});
  if(r.error||r.status!==0)throw Error('PDF render failed: install Poppler and confirm page/crop');
  const png=PNG.sync.read(fs.readFileSync(out));if(png.width!==w||png.height!==h){fs.unlinkSync(out);throw Error('Crop outside page or different dimensions');}
  write(out+'.mapping.json',{pdfSha256:hash(input),page,crop,dpi:96,width:w,height:h,sha256:hash(out)});
  console.log('Candidate '+out+' created. Review manually before approval.');
}
function baseline(a,c) {
  const kind=arg(a,'kind');if(!['design','regression'].includes(kind))throw Error('Kind must be design or regression');
  const approvedBy=arg(a,'approved-by'),screen=slug(arg(a,'screen')),state=slug(arg(a,'state')),viewport=slug(arg(a,'viewport'));
  if(a.confirm!=='I-REVIEWED-THE-IMAGE')throw Error('Explicit human review is required');
  const s=c.screens.find(x=>x.id===screen),st=s?.states.find(x=>x.id===state),v=c.viewports.find(x=>x.name===viewport);if(!st||!v)throw Error('Unknown screen/state/viewport');
  const input=arg(a,'input'),img=PNG.sync.read(fs.readFileSync(input));if(img.width!==v.width||img.height!==v.height)throw Error('Image dimensions must equal selected viewport');
  let mapping={};
  if(kind==='design'){mapping=read(input+'.mapping.json');if(mapping.sha256!==hash(input))throw Error('PDF mapping hash mismatch');}
  const name=screen+'_'+state+'_'+viewport+'_'+c.settings.theme+'_'+hash(input).slice(0,16)+'.png',dest=within('baselines/'+kind,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});if(!exists(dest))fs.copyFileSync(input,dest);
  const local=exists('config/screens.local.json')?read('config/screens.local.json'):[];
  const current=structuredClone(s),cs=current.states.find(x=>x.id===state);
  cs.references??={};cs.references[viewport]??={};cs.references[viewport][kind]={...mapping,file:name,sha256:hash(dest),approvedBy,approvedAt:new Date().toISOString(),theme:c.settings.theme};
  const idx=local.findIndex(x=>x.id===screen);if(idx>=0)local[idx]=current;else local.push(current);
  write('config/screens.local.json',local);console.log('Approved '+kind+' reference recorded in local configuration.');
}
function clean(c,a) {
 if(a.confirm!=='DELETE-OLD-REPORTS')throw Error('Use --confirm DELETE-OLD-REPORTS');
 const days=c.settings.reportRetentionDays;if(!Number.isFinite(days)||days<1)throw Error('Invalid retention days');
 if(exists('reports'))for(const f of fs.readdirSync('reports',{withFileTypes:true}))if(f.isDirectory()&&/^\d{4}-\d{2}-\d{2}T/.test(f.name)&&Date.now()-fs.statSync(path.join('reports',f.name)).mtimeMs>days*86400000)fs.rmSync(path.join('reports',f.name),{recursive:true});
}
try {
 const [command,...rest]=process.argv.slice(2),a=parseArgs(rest),c=config();
 if(command==='setup')await setup(c);
 else if(command==='contract')await contract(c,a);
 else if(command==='auth')await auth(c,a);
 else if(command==='discover')await discover(c);
 else if(command==='preflight'){const errors=preflight(c,a);console.log(errors.length?errors.join('\n'):'Preflight passed');if(errors.length)process.exitCode=1;}
 else if(command==='verify'){
   if(a.failed){const previous=read(arg(a,'failed'));const failed=[...new Set(previous.matrix.filter(x=>x.status==='FAIL').map(x=>x.screenId))];if(!failed.length)throw Error('No failed screens in supplied report');a.screens=failed.join(',');}
   // Operator must affirm that the URL is the approved non-production environment.
   if(a.confirm!=='NON-PRODUCTION')throw Error('Use --confirm NON-PRODUCTION after verifying org identity');
   print(await execute(c,a));
 }
 else if(command==='pdf')pdf(a);
 else if(command==='baseline')baseline(a,c);
 else if(command==='clean')clean(c,a);
 else if(command==='correlate')console.log(correlate(arg(a,'report'),arg(a,'source-root')));
 else if(command==='demo')print(await demo(a));
 else throw Error('Commands: auth, discover, preflight, verify, pdf, baseline, clean, demo');
}catch(e){console.error('BLOCKED: '+String(e.message).split('\n')[0]);process.exitCode=1;}
