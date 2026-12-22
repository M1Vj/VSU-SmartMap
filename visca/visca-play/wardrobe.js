import * as T from 'three';
import {createAvatar} from './avatar.js';
import {outfits} from './activities.js';

export const species=['Carabao','Cat','Pup','Bunny','Frog','Fox','Panda','Otter','Python'];
export const clothing=['Varsity','Sundress','Overalls','Hoodie','Sailor','Sport kit','Skirt','Field vest'];
const swatches=['#ff7046','#234f78','#f4b63f','#24704c','#713e8d','#18ada1','#ea5685'];
// Render both the portrait and the fitting room with a single small reusable stage.
export function studio(portrait){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,12);
  const sun=new T.DirectionalLight(0xfff2d8,2.2);sun.position.set(-3,4,5);
  scene.add(sun,new T.HemisphereLight(0xffffff,0xffe4c1,2));
  const stage=renderer.domElement;
  let model;
  function dress(look){
    if(model){scene.remove(model.root);model.dispose()}
    model=createAvatar(look);scene.add(model.root);
  }
  function render(height,size,angle,time=0){
    camera.position.set(0,height+.17,5);camera.lookAt(0,height,0);
    camera.zoom=1/size;camera.updateProjectionMatrix();
    model.root.rotation.y=angle;
    model.animate({dt:.033,time,speed:0,air:false,wave:false});
    renderer.render(scene,camera);
  }
  function badge(look){
    dress(look);renderer.setSize(160,160,false);render(1.5,look.species===3?1.12:.87,.15);
    const ctx=portrait.getContext('2d');ctx.clearRect(0,0,128,128);ctx.drawImage(stage,0,0,128,128);
  }
  function open({body,el,button,field,data,apply}){
    const look={species:data.species,outfit:data.outfit,color:data.color,hat:data.hat};
    const preview=el('div','',body,'preview');preview.append(stage);
    renderer.setSize(440,440,false);
    let angle=0,frame,last=-100;
    const turn=button('↻',()=>{angle+=Math.PI/2},preview,'turn');
    turn.setAttribute('aria-label','Turn character');
    const description=el('strong','',preview);
    const name=field('Nickname',data.name,16);
    const note=el('p','Use a nickname, never your real name.');
    const tabs=el('div','',body,'tabs');
    const options=el('div','',body,'styles');
    const colors=el('div','',body,'palette');
    function refresh(){
      dress(look);
      description.textContent=species[look.species]+' · '+clothing[look.outfit];
      for(const group of [options,colors])for(const b of group.children){
        const active=String(look[b.dataset.key])===b.value;
        b.setAttribute('aria-pressed',String(active));
        if(group===colors)b.textContent=active?'✓':'';
      }
    }
    function choice(parent,key,value,label){
      const b=button(label,()=>{look[key]=value;refresh()},parent,key==='color'?'swatch':'');
      b.dataset.key=key;b.value=value;
      return b;
    }
    function showTab(key){
      for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.value===key));
      options.replaceChildren();
      if(key==='hat')outfits.forEach(([label,,hint,earned],i)=>{
        const available=earned(data.stamps);
        const b=choice(options,key,i,label);b.disabled=!available;
        if(!available)el('small',hint,b);
      });
      else (key==='species'?species:clothing).forEach((label,i)=>choice(options,key,i,label));
      refresh();
    }
    for(const [key,label] of [['species','Animal'],['outfit','Clothes'],['hat','Hats']])
      button(label,()=>showTab(key),tabs).value=key;
    swatches.forEach((color,i)=>{
      const b=choice(colors,'color',color,'');b.style.backgroundColor=color;
      b.setAttribute('aria-label',['Coral','Navy','Gold','Forest','Purple','Turquoise','Rose'][i]);
    });
    button('Save look',()=>{
      const next=name.value.trim();
      if(!/^[\p{L}\p{N} _-]{1,16}$/u.test(next)){note.textContent='Use letters, numbers, spaces, hyphens or underscores.';name.focus();return}
      const result={...look,name:next};badge(result);apply(result);
    },body,'primary');
    showTab('species');
    function tick(t){
      if(t-last>33){render(1.29,1.44,angle+.21*Math.sin(t*.0018),t/1000);last=t}
      frame=requestAnimationFrame(tick);
    }
    tick(performance.now());
    return ()=>{cancelAnimationFrame(frame);stage.remove()};
  }
  return {badge,open,dispose(){model?.dispose();renderer.dispose();renderer.forceContextLoss()}};
}
