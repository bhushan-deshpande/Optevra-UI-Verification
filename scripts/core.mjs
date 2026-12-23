import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
export const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const write = (f, value) => { fs.mkdirSync(path.dirname(f), {recursive:true}); fs.writeFileSync(f, JSON.stringify(value, null, 2)+'\n', {mode:0o600}); };
export const hash = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export const slug = v => { if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(v)) throw Error('Invalid identifier'); return v; };
export const within = (root, f) => {
  const target = path.resolve(root,f); if (!target.startsWith(path.resolve(root)+path.sep)) throw Error('Path outside allowed directory');
  return target;
};
export const exists = f => fs.existsSync(f);
export function config() {
  const settings = {...read('config/settings.json'), ...(exists('config/local.json') ? read('config/local.json') : {})};
  if (process.env.OPTEVRA_URL) settings.url=process.env.OPTEVRA_URL;
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) settings.browserExecutable=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const canonical=read('config/screens.json'), local=exists('config/screens.local.json')?read('config/screens.local.json'):[];
  const screens=canonical.map(s=>{const override=local.find(x=>x.id===s.id)||{}; const states=s.states.map(st=>({...st,...(override.states||[]).find(x=>x.id===st.id)})); if((override.states||[]).some(x=>!s.states.some(st=>st.id===x.id))) throw Error('Unknown state in '+s.id); return {...s,...override,mandatory:s.mandatory,states};});
  if(local.some(s=>!canonical.some(c=>c.id===s.id))) throw Error('Unknown screen in local configuration');
  if(new Set(local.map(s=>s.id)).size!==local.length) throw Error('Duplicate local screen');
  return {settings,screens,viewports:read('config/viewports.json')};
}
export function originAllowed(url,settings) { try {const u=new URL(url); return (u.protocol==='https:' || (settings.environment==='synthetic' && ['127.0.0.1','localhost'].includes(u.hostname))) && !u.username && !u.password && settings.allowedOrigins.includes(u.origin);}catch{return false;} }
export function target(s,settings) {const url=new URL(s.path,settings.url); if(!originAllowed(url,settings)) throw Error('Screen URL is outside approved origins'); return url.href;}
export function validateLocator(l) { const fake=new Proxy({}, {get:()=>()=>true}); locator(fake,l); }
export function locator(page,l) {
  if (!l || typeof l!=='object') throw Error('Missing locator');
  if(l.testId) return page.getByTestId(l.testId);
  if(l.role) return page.getByRole(l.role,{name:l.name,exact:l.exact!==false});
  if(l.label) return page.getByLabel(l.label,{exact:l.exact!==false});
  if(l.text) return page.getByText(l.text,{exact:l.exact!==false});
  if(l.css && !['body','html','*'].includes(l.css.trim().toLowerCase())) return page.locator(l.css);
  throw Error('Invalid or overly broad locator');
}
export function selection(c,args) {
  const ids=args.screens?.split(',').filter(Boolean);
  if(ids && ids.some(id=>!c.screens.some(s=>s.id===id))) throw Error('Unknown screen selection');
  const screens=c.screens.filter(s=>ids?ids.includes(s.id):s.mandatory||s.enabled);
  if(args.state){if(!ids||ids.length!==1)throw Error('--state requires exactly one --screens ID'); const states=screens[0].states.filter(st=>st.id===args.state);if(!states.length)throw Error('Unknown screen state');return [{...screens[0],states}];}
  return screens;
}
export function types(args) {
  const all=['functional','visual','regression','responsive','accessibility','runtime','performance'];
  const result=args.types?args.types.split(','):all;
  if(!result.length||result.some(t=>!all.includes(t))) throw Error('Unknown verification type');
  return result;
}
export function baselinePath(ref,kind,settings) {
  if(!ref || !ref.approvedBy || !ref.approvedAt || !/^[a-f0-9]{64}$/.test(ref.sha256||'')) throw Error('Approved baseline missing');
  if(kind==='design' && !(ref.pdfSha256 && Number.isInteger(ref.page) && Array.isArray(ref.crop) && ref.crop.length===4)) throw Error('Design baseline mapping missing');
  if(ref.theme!==settings.theme) throw Error('Baseline theme mismatch');
  const file=within('baselines/'+kind,ref.file);
  if(!exists(file)||hash(file)!==ref.sha256) throw Error('Baseline file missing or hash mismatch');
  return file;
}
export function preflight(c,args,{auth=true}={}) {
  const errors=[], wanted=types(args), {settings,viewports}=c;
  if(!['development','sandbox','synthetic'].includes(settings.environment)) errors.push('Only non-production environments permitted');
  if(!originAllowed(settings.url,settings)) errors.push('Set URL and exact approved origins');
  if(settings.environment!=='synthetic' && !settings.authReady) errors.push('Configure authenticated app-ready locator');
  if(auth && settings.environment!=='synthetic' && !exists(settings.authState)) errors.push('Run npm run auth to capture session');
  if(!viewports.length || viewports.some(v=>!Number.isInteger(v.width)||!Number.isInteger(v.height)||v.width<320||v.height<240)) errors.push('Invalid viewports');
  if(!['light','dark'].includes(settings.theme)) errors.push('Theme must be light or dark');
  for(const key of ['designThresholdPercent','regressionThresholdPercent']) if(!Number.isFinite(settings[key])||settings[key]<0||settings[key]>100) errors.push('Invalid '+key);
  const selected=selection(c,args);
  if(!selected.length) errors.push('No screens selected');
  for(const s of selected) {
    if(!s.enabled || !s.path || !s.ready) { errors.push(s.id+': disabled or missing route/ready locator'); continue; }
    try{ target(s,settings); validateLocator(s.ready); }catch(e){ errors.push(s.id+': '+e.message); }
    const states=s.states||[];
    if(!states.length) errors.push(s.id+': no states');
    for(const st of states) {
      const context=s.id+'/'+st.id;
      if(!st.configured||!st.checks?.length) errors.push(context+': screen-state contract incomplete');
      if(st.fixture&&!settings.fixtures.some(f=>f.id===st.fixture&&f.verified===true)) errors.push(context+': fixture unverified');
      if((st.actions||[]).some(a=>!['click','fill','select','press','hover'].includes(a.type))) errors.push(context+': unsupported action');
      if((st.actions||[]).some(a=>a.mutates===true||a.readOnly!==true) && settings.environment!=='synthetic') errors.push(context+': action must be reviewed and explicitly readOnly; use pre-seeded fixture');
      for(const item of [...(st.actions||[]),...(st.checks||[]),...(st.geometry||[])]) try{validateLocator(item.locator);}catch(e){errors.push(context+': '+e.message);}
      if(settings.environment!=='synthetic' && !st.fixture) errors.push(context+': dedicated fixture ID required');
      for(const viewport of viewports) for(const kind of ['design','regression']) {
        if(!wanted.includes(kind==='design'?'visual':'regression')) continue;
        try { baselinePath(st.references?.[viewport.name]?.[kind],kind,settings); }catch(e){errors.push(context+'/'+viewport.name+'/'+kind+': '+e.message);}
      }
    }
  }
  return errors;
}
export function compare(reference,actual,diff,threshold) {
  const a=PNG.sync.read(fs.readFileSync(reference)), b=PNG.sync.read(fs.readFileSync(actual));
  if(a.width!==b.width||a.height!==b.height) throw Error('Reference and actual image dimensions differ');
  const d=new PNG({width:a.width,height:a.height});
  const n=pixelmatch(a.data,b.data,d.data,a.width,a.height,{threshold:0.1,diffMask:true});
  fs.writeFileSync(diff,PNG.sync.write(d));
  let left=a.width,top=a.height,right=-1,bottom=-1;
  for(let y=0;y<a.height;y++) for(let x=0;x<a.width;x++) if(d.data[(y*a.width+x)*4+3]) {left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  const percent=n/(a.width*a.height)*100;
  return {percent,changedPixels:n,bounds:n?{left,top,right,bottom}:null,pass:percent<=threshold};
}
export function parseArgs(argv) {const a={}; for(let i=0;i<argv.length;i++){if(!argv[i].startsWith('--')) throw Error('Unexpected argument: '+argv[i]); const key=argv[i].slice(2); a[key]=argv[i+1]&&!argv[i+1].startsWith('--')?argv[++i]:true;} return a;}
export function safeName(value) { return String(value??'').replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,96); }
