import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { baselinePath, compare, exists, locator, originAllowed, preflight, safeName, selection, target, types, write } from './core.mjs';
import { report } from './report.mjs';
export async function launch(settings,headless=true) {
  return chromium.launch({headless,...(settings.browserExecutable?{executablePath:settings.browserExecutable}:{})});
}
export async function ready(page,settings,screen) {
  if (!originAllowed(page.url(),settings)) throw Error('Unexpected navigation or authentication redirect');
  if(settings.authReady) await locator(page,settings.authReady).waitFor({state:'visible',timeout:settings.timeoutMs});
  if(screen) await locator(page,screen.ready).waitFor({state:'visible',timeout:settings.timeoutMs});
  if(!originAllowed(page.url(),settings)) throw Error('Unexpected navigation or authentication redirect');
}
const short = e => String(e?.message||e).split('\n')[0].slice(0,240);
async function action(page,a) {
  const l=locator(page,a.locator);
  if(a.type==='click') await l.click();
  else if(a.type==='fill') await l.fill(String(a.value??''));
  else if(a.type==='select') await l.selectOption(a.value);
  else if(a.type==='press') await l.press(a.value);
  else if(a.type==='hover') await l.hover();
  else throw Error('Unsupported action');
}
async function check(page,c) {
  const l=locator(page,c.locator);
  if(c.assert==='visible') await l.waitFor({state:'visible'});
  else if(c.assert==='hidden') await l.waitFor({state:'hidden'});
  else if(c.assert==='count') {const n=await l.count();if(n!==c.value) throw Error('Expected count '+c.value+', actual '+n);}
  else if(c.assert==='text') {let t=await l.innerText();if(!t.includes(c.value)) throw Error('Expected text not present');}
  else if(c.assert==='enabled') {if(!await l.isEnabled()) throw Error('Control disabled');}
  else if(c.assert==='disabled') {if(await l.isEnabled()) throw Error('Control enabled');}
  else if(c.assert==='style') {const actual=await l.evaluate((el,p)=>getComputedStyle(el).getPropertyValue(p),c.name);if(actual.trim()!==String(c.value).trim())throw Error('Computed style differs');}
  else if(c.assert==='attribute') {if(await l.getAttribute(c.name)!==c.value) throw Error('Expected attribute differs');}
  else if(c.assert==='value') {if(await l.inputValue()!==c.value) throw Error('Input value differs');}
  else throw Error('Unknown assertion');
}
function add(run,ctx,category,expected,actual,extra={}) {
  const f={runId:run.runId,findingId:'UI-'+String(run.findings.length+1).padStart(4,'0'),requirementId:({functional:'G01',visual:'G03',regression:'G08',responsive:'G03',accessibility:'G01',runtime:'G01',performance:'G09',preflight:'G01'})[category]||'G01',testId:extra.testId||ctx.stateId+'-'+category,screenId:ctx.screenId,stateId:ctx.stateId,viewport:ctx.viewport,category,severity:extra.severity||'P1',expected,actual,candidateLwc:ctx.candidateLwc,sourcePath:ctx.sourcePath,owner:ctx.owner,rootCauseStatus:'unverified',remediation:'Inspect the observed evidence and candidate LWC source before assigning cause; fix and rerun the same contract.',status:'open',retestResult:'pending',timestamp:new Date().toISOString(),...extra};
  const exception=run.exceptions.find(x=>x.screenId===f.screenId&&x.stateId===f.stateId&&x.viewport===f.viewport&&x.testId===f.testId&&x.owner&&x.reason&&Date.parse(x.expiresAt)>Date.now());
  if(exception&&f.severity==='P2'){f.status='accepted';f.exceptionId=exception.id;}
  run.findings.push(f);return f;
}
export async function execute(c,args={},mode='live') {
  const {settings}=c,wanted=types(args),runId=new Date().toISOString().replace(/[:.]/g,'-')+'-'+Math.random().toString(16).slice(2,8);
  const dir=path.join('reports',runId);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const run={runId,mode,environment:settings.environment,scope:(args.state?'selected screen/state':args.screens?'selected screens':'mandatory screens')+(args.types?' / selected verification types':' / full verification types'),status:'BLOCKED',executed:0,passed:0,findings:[],matrix:[],exceptions:settings.exceptions||[],types:wanted,theme:settings.theme};
  const errors=preflight(c,args);
  if(errors.length) { for(const err of errors) add(run,{screenId:'configuration',stateId:'preflight',viewport:'all'},'preflight','Complete preflight',err,{severity:'P0'}); report(dir,run);return {run,dir};}
  let browser;
  try {
    browser=await launch(settings);
    for(const s of selection(c,args)) for(const st of s.states) for(const v of c.viewports) {
      const ctx={screenId:s.id,stateId:st.id,viewport:v.name,candidateLwc:s.candidateLwc,sourcePath:s.sourcePath,owner:s.owner};
      const stem=[s.id,st.id,v.name].map(safeName).join('_'), sub='evidence/'+stem, out=path.join(dir,sub);fs.mkdirSync(out,{recursive:true,mode:0o700});
      const start=Date.now(), before=run.findings.length;let context,page;const runtime=[];
      try {
        context=await browser.newContext({viewport:{width:v.width,height:v.height},deviceScaleFactor:1,colorScheme:settings.theme,locale:settings.locale,timezoneId:settings.timezone,...(mode==='live'?{storageState:settings.authState}:{})});
        await context.tracing.start({screenshots:true,snapshots:true,sources:false});
        page=await context.newPage(); page.setDefaultTimeout(settings.timeoutMs);
        page.on('pageerror',()=>runtime.push('Uncaught page exception'));
        page.on('console',m=>{if(m.type()==='error')runtime.push('Console error');});
        const ignored=u=>(settings.ignoreNetworkUrls||[]).some(p=>u.startsWith(p));
        page.on('requestfailed',r=>{if(!ignored(r.url()))runtime.push('Request failed: '+new URL(r.url()).origin);});
        page.on('response',r=>{if(r.status()>=400&&!ignored(r.url()))runtime.push('HTTP '+r.status()+' from '+new URL(r.url()).origin);});
        await page.goto(target(s,settings),{waitUntil:'domcontentloaded',timeout:settings.timeoutMs});
        await ready(page,settings,s);
        const initial=Date.now()-start;
        if(wanted.includes('performance')&&initial>settings.readinessBudgetMs)add(run,ctx,'performance','Ready within '+settings.readinessBudgetMs+' ms',initial+' ms',{severity:'P2',testId:'page-readiness'});
        for(const [i,a] of (st.actions||[]).entries()){
          const t=Date.now();await action(page,a);await ready(page,settings,null);
          if(wanted.includes('performance')&&Date.now()-t>settings.interactionBudgetMs)add(run,ctx,'performance','Action within budget',Date.now()-t+' ms',{severity:'P2',testId:'action-'+i});
        }
        // Mandatory checks always run; visual-only runs cannot skip screen-state identity.
        for(const c of st.checks) try{await check(page,c);}catch(e){add(run,ctx,'functional',c.assert+' assertion '+c.id,short(e),{testId:c.id,severity:c.severity||'P0',componentSelector:c.locator,remediation:c.assert==='style'?'Inspect CSS/design tokens for '+c.name:'Inspect the configured locator and relevant LWC source; retest.'});}
        const mask=(st.masks||[]).map(l=>locator(page,l));
        await page.screenshot({path:path.join(out,'actual.png'),animations:'disabled',caret:'hide',mask,maskColor:'#636363'});
        if(wanted.includes('responsive')){
          const geo=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,height:document.documentElement.clientHeight}));
          if(geo.scroll>geo.width+2)add(run,ctx,'responsive','No horizontal document overflow',geo.scroll-geo.width+' px overflow',{testId:'document-overflow',observedDelta:geo});
          const measurements=[];
          for(const g of st.geometry||[]){
            const l=locator(page,g.locator);const b=await l.boundingBox({timeout:Math.min(settings.timeoutMs,1000)}).catch(()=>null);measurements.push({id:g.id,box:b});
            const bad=!b||b.x<0||b.x+b.width>v.width+2||(g.minWidth!==undefined&&b.width<g.minWidth)||(g.maxHeight!==undefined&&b.height>g.maxHeight)||(g.expectedX!==undefined&&Math.abs(b.x-g.expectedX)>(g.tolerance??4))||(g.expectedY!==undefined&&Math.abs(b.y-g.expectedY)>(g.tolerance??4));
            if(bad)add(run,ctx,'responsive','Component within geometry contract',b?'Component shifted, clipped or outside size bounds':'Component missing',{testId:g.id,observedDelta:b,componentSelector:g.locator});
          }
          write(path.join(out,'geometry.json'),{document:geo,measurements});
        }
        if(wanted.includes('accessibility')){
          let builder=new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']);
          if(st.a11yScope)builder=builder.include(st.a11yScope);
          const result=await builder.analyze();
          const violations=result.violations.map(a=>({id:a.id,impact:a.impact,help:a.help,helpUrl:a.helpUrl,nodes:a.nodes.map(n=>n.target)}));
          write(path.join(out,'accessibility.json'),violations);
          for(const a of violations)add(run,ctx,'accessibility','No '+a.impact+' violation',a.help,{testId:a.id,severity:['critical','serious'].includes(a.impact)?'P1':'P2',componentSelector:a.nodes,evidence:{accessibility:sub+'/accessibility.json'}});
        }
        for(const kind of ['design','regression']){
          if(!wanted.includes(kind==='design'?'visual':'regression'))continue;
          const ref=baselinePath(st.references[v.name][kind],kind,settings);
          fs.copyFileSync(ref,path.join(out,kind+'-reference.png'));
          const d=compare(ref,path.join(out,'actual.png'),path.join(out,kind+'-diff.png'),settings[kind+'ThresholdPercent']);
          if(!d.pass)add(run,ctx,kind==='design'?'visual':'regression','Approved '+kind+' threshold',d.percent.toFixed(3)+'% changed pixels',{testId:kind+'-diff',observedDelta:d,evidence:{reference:sub+'/'+kind+'-reference.png',difference:sub+'/'+kind+'-diff.png'}});
          write(path.join(out,kind+'-metrics.json'),d);
        }
        if(wanted.includes('runtime'))for(const r of [...new Set(runtime)])add(run,ctx,'runtime','No unexpected browser or network errors',r,{testId:'runtime-'+r});
      }catch(e){add(run,ctx,'functional','Successful screen/state execution',short(e),{severity:'P0',testId:'execution'});}
      finally{
        if(page&&!exists(path.join(out,'actual.png')))try{await ready(page,settings,null);await page.screenshot({path:path.join(out,'actual.png'),animations:'disabled',mask:(st.masks||[]).map(l=>locator(page,l)),maskColor:'#636363'});}catch{}
        if(context){try{if(page&&originAllowed(page.url(),settings)){await ready(page,settings,null);await context.tracing.stop({path:path.join(out,'trace.zip')});}else await context.tracing.stop();}catch(e){add(run,ctx,'runtime','Trace recorded','Trace unavailable',{severity:'P0'});}await context.close();}
        const findings=run.findings.slice(before);
        for(const f of findings)f.evidence={...f.evidence,...(exists(path.join(out,'actual.png'))?{actual:sub+'/actual.png'}:{}),...(exists(path.join(out,'trace.zip'))?{trace:sub+'/trace.zip'}:{})};
        const passed=!findings.some(f=>f.status!=='accepted');run.executed++;if(passed)run.passed++;
        run.matrix.push({...ctx,status:passed?'PASS':'FAIL',ms:Date.now()-start});
      }
    }
    run.status=run.executed&&run.executed===run.passed?'PASS':'FAIL';
  } catch(e){add(run,{screenId:'runner',stateId:'execution',viewport:'all'},'runtime','Browser execution',short(e),{severity:'P0'});run.status='FAIL';}
  finally {if(browser)await browser.close();report(dir,run);}
  return {run,dir};
}
