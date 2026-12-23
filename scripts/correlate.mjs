import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {read,write,within,hash} from './core.mjs';
export function correlate(reportFile,sourceRoot) {
  const r=read(reportFile),git=spawnSync('git',['-C',sourceRoot,'rev-parse','HEAD'],{encoding:'utf8'}),revision=git.status===0?git.stdout.trim():null;
  const results=r.findings.filter(f=>f.sourcePath).map(f=>{
    const dir=within(sourceRoot,f.sourcePath), files=[];
    if(fs.existsSync(dir)&&fs.statSync(dir).isDirectory()&&fs.realpathSync(dir).startsWith(fs.realpathSync(sourceRoot)+path.sep)) {
      const hint=f.componentSelector?.testId||f.componentSelector?.css||f.componentSelector?.name;
      for(const filename of fs.readdirSync(dir).filter(n=>/\.(html|css|js)$/.test(n))){
        const full=path.join(dir,filename);if(!fs.realpathSync(full).startsWith(fs.realpathSync(sourceRoot)+path.sep))continue;
        const content=fs.readFileSync(full,'utf8').split(/\r?\n/);
        files.push({path:path.relative(sourceRoot,full),sha256:hash(full),matchingLines:hint?content.flatMap((s,i)=>s.includes(hint)?[i+1]:[]).slice(0,30):[]});
      }
    }
    return {findingId:f.findingId,candidateLwc:f.candidateLwc,revision,sourceFiles:files,rootCauseStatus:files.length?'suspected':'unverified',recommendation:'Review listed files and matching lines; confirm cause manually and verify fix on the same screen/state.'};
  });const dest=path.join(path.dirname(reportFile),'source-correlation.json');write(dest,{revision,results});return dest;
}
