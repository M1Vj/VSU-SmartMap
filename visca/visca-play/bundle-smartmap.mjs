// Build against the target app's locked toolchain without adding runtime packages.
// Visca Play game mode is archived (see ARCHIVE.md); this entry only registers <visca-map>
// while keeping the public/visca-play/game.js output path for compatibility.
import {createHash} from 'node:crypto';
import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
const here=import.meta.dirname;
const args=process.argv.slice(2);
let check=false;
let stopFlags=false;
const positional=[];
for(const arg of args){
  if(!stopFlags&&arg==='--'){stopFlags=true;continue;}
  if(!stopFlags&&arg==='--check'){check=true;continue;}
  if(!stopFlags&&arg.startsWith('-'))throw Error(`Unknown option: ${arg}`);
  positional.push(arg);
}
if(positional.length>1)throw Error(`Unexpected arguments: ${positional.slice(1).join(' ')}`);
const target=resolve(positional[0]||'');
if(!existsSync(join(target,'components/map/campus-3d-control.tsx')))throw Error('Pass the SmartMap checkout with the 3D map control.');
const {buildSync}=createRequire(join(target,'package.json'))('esbuild');
const read=f=>readFileSync(join(here,f),'utf8');
const mapCss=read('map-mode.css')+'\n'+read('map-labels.css');
const three='../campus-3d-command/vendor/three/';
const result=buildSync({
  write:false,
  stdin:{contents:`
    import {makeMapView,createMapCamera} from './map-view.js';
    import {createRenderClient} from './map-render-client.js';
    import {installMapWorker} from './map-render-worker.js';
    import {defineViscaMap} from './map-mode.js';
    if (typeof document === 'undefined') installMapWorker(self, makeMapView);
    else {
      const client = createRenderClient({url: document.currentScript?.src, makeMapView, createMapCamera});
      const MapElement = defineViscaMap({makeMapView: client.makeView,css:${JSON.stringify(mapCss)},runtimeDeps:{settleDelayMs:280}});
      MapElement.prewarm = client.prewarm;
    }
  `,resolveDir:here},
  bundle:true,minify:true,format:'iife',target:'es2022',legalComments:'inline',
  banner:{js:'/*! Visca 3D Map · SmartMap campus mode. Built with visca/visca-play/bundle-smartmap.mjs.\n'+read(three+'LICENSE')+'\n'+read('../campus-3d-command/vsu_campus_data.js').split('*/')[0].slice(3)+'*/'},
  alias:{three:join(here,three+'three.module.min.js')},
  outfile:join(target,'public/visca-play/game.js')
});
// Normalize trailing whitespace in the generated shader source.
const [bundle]=result.outputFiles;
const expected=Buffer.from(bundle.text.replace(/[ \t]+$/gm,''),'utf8');
const expectedSha=createHash('sha256').update(expected).digest('hex');
const swPath=join(target,'public/sw.js');
const swDigestRe=/(const VISCA_BUNDLE_SHA256 = ['"])([^'"]+)(['"];)/g;
function checkOrSyncSwDigest(checkOnly){
  if(!existsSync(swPath))return;
  const swSource=readFileSync(swPath,'utf8');
  const matches=[...swSource.matchAll(swDigestRe)];
  if(matches.length!==1){
    const message=`Visca 3D map service worker digest marker missing or duplicated in ${swPath}.`;
    if(checkOnly){
      console.error(message);
      process.exit(1);
    }
    throw Error(message);
  }
  const actualSwSha=matches[0][2];
  if(checkOnly){
    if(actualSwSha!==expectedSha){
      console.error(`Visca 3D map service worker cache digest mismatch: ${swPath} (actual sha256=${actualSwSha.slice(0,12)}, expected sha256=${expectedSha.slice(0,12)}). Rebuild with: node visca/visca-play/bundle-smartmap.mjs .`);
      process.exit(1);
    }
    return;
  }
  if(actualSwSha!==expectedSha){
    const updated=swSource.replace(swDigestRe,(_,prefix,_old,suffix)=>`${prefix}${expectedSha}${suffix}`);
    writeFileSync(swPath,updated);
  }
}
if(check){
  let actual;
  try{
    actual=readFileSync(bundle.path);
  }catch(error){
    console.error(`Visca 3D map bundle cannot be read: ${bundle.path} (${error.code||error.message}).`);
    process.exit(1);
  }
  if(!actual.equals(expected)){
    const actualSha=createHash('sha256').update(actual).digest('hex');
    console.error(`Visca 3D map bundle mismatch: ${bundle.path} (actual ${actual.length} bytes sha256=${actualSha.slice(0,12)}, expected ${expected.length} bytes sha256=${expectedSha.slice(0,12)}). Rebuild with: node visca/visca-play/bundle-smartmap.mjs .`);
    process.exit(1);
  }
  checkOrSyncSwDigest(true);
  console.log(`Visca 3D map bundle OK: ${bundle.path} (${expected.length} bytes, sha256=${expectedSha.slice(0,12)})`);
  process.exit(0);
}
// Validate sw.js marker before writing outputs when sw.js exists.
if(existsSync(swPath)){
  const swSource=readFileSync(swPath,'utf8');
  if([...swSource.matchAll(swDigestRe)].length!==1){
    throw Error(`Visca 3D map service worker digest marker missing or duplicated in ${swPath}.`);
  }
}
mkdirSync(join(target,'public/visca-play'),{recursive:true});
writeFileSync(bundle.path,expected);
checkOrSyncSwDigest(false);
