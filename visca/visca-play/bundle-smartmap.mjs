// Build against the target app's locked toolchain without adding runtime packages.
import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
const here=import.meta.dirname;
const target=resolve(process.argv[2]||'');
if(!existsSync(join(target,'components/map/visca-play-control.tsx')))throw Error('Pass the SmartMap checkout with the Play control.');
const {buildSync}=createRequire(join(target,'package.json'))('esbuild');
const read=f=>readFileSync(join(here,f),'utf8');
const svg='data:image/svg+xml;base64,'+Buffer.from(read('pip.svg')).toString('base64');
const shell=existsSync(join(here,'game-shell.html'))?read('game-shell.html'):read('index.html').split('<body>')[1].split('<script type="module">')[0];
const body=shell.replaceAll('pip.svg',svg);
const css=read('game.css').replaceAll(':root',':host').replace('body{',':host{');
const three='../campus-3d-command/vendor/three/';
const result=buildSync({
  write:false,
  stdin:{contents:`
    import {mountGame} from './game.js';
    class ViscaGame extends HTMLElement {
      connectedCallback(){
        if(this.game)return;
        const root=this.shadowRoot||this.attachShadow({mode:'open'});
        root.innerHTML=${JSON.stringify('<style>'+css+'</style>'+body)};
        try{
          this.game=mountGame(root,{
            lat:Number(this.dataset.lat),lng:Number(this.dataset.lng),
            pinName:this.dataset.pinName,pinCode:this.dataset.pinCode,
            heading:Number(this.dataset.heading),
            onPhotos:detail=>this.dispatchEvent(new CustomEvent('visca-photos',{detail})),
            onExit:detail=>this.dispatchEvent(new CustomEvent('visca-exit',{detail}))
          });
        }catch(error){
          console.error('Visca Play startup failed',error);
          this.dispatchEvent(new Event('visca-error'));
        }
      }
      exit(){this.game?.exit()}
      resume(){this.game?.resume()}
      disconnectedCallback(){
        this.game?.dispose();
        this.game=null;
        this.shadowRoot?.replaceChildren();
      }
    }
    if(!customElements.get('visca-game'))customElements.define('visca-game',ViscaGame);
  `,resolveDir:here},
  bundle:true,minify:true,format:'iife',target:'es2022',legalComments:'inline',
  banner:{js:'/*! Visca Play · SmartMap campus mode. Built with visca/visca-play/bundle-smartmap.mjs.\n'+read(three+'LICENSE')+'\n'+read('../campus-3d-command/vsu_campus_data.js').split('*/')[0].slice(3)+'*/'},
  alias:{three:join(here,three+'three.module.min.js')},
  outfile:join(target,'public/visca-play/game.js')
});
mkdirSync(join(target,'public/visca-play'),{recursive:true});
// Normalize trailing whitespace in the generated shader source.
const [bundle]=result.outputFiles;
writeFileSync(bundle.path,bundle.text.replace(/[ \t]+$/gm,''));
