// Play mode integration with the real Leaflet container and production game.
// No location, tile server, user credentials or hosted writes.
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { useState } from "react";
      import { MapContainer, useMap } from "./components/map/leaflet-react";
      import { ViscaPlayControl } from "./components/map/visca-play-control";
      import { PlayButton } from "./components/map/play-button";
      import { SettingsDropdown } from "./components/layout/settings-dropdown";
      import { usePinLaunch } from "./components/map/play-from-pin";
      const pin={id:"lib",name:"University Library",code:"LIB",coordinates:{lat:10.74377,lng:124.79468}};
      const annex={...pin,id:"annex",code:"ANNEX"};
      function Controls(){
        const map=useMap(), launch=usePinLaunch(), [nav,setNav]=useState(false);
        window.position=()=>[map.getCenter(),map.getZoom(),map.keyboard.enabled()];
        return <div style={{position:"absolute",zIndex:2000,left:4,top:80}}>
          <button id="pin" disabled={!launch} onClick={()=>launch(pin)}>Explore this pin</button>
          <button id="nav" onClick={()=>setNav(!nav)}>Directions</button>
          {!nav && <ViscaPlayControl facilities={[pin,annex]}/>}
        </div>
      }
      createRoot(document.getElementById("mount")).render(<>
        <header style={{position:"fixed",top:5,right:5,zIndex:2500}}><PlayButton/><SettingsDropdown/></header>
        <MapContainer center={[10.744,124.792]} zoom={18}
        style={{width:"100vw",height:"100dvh"}}><Controls/></MapContainer></>);
    `,
    loader: "tsx", resolveDir: process.cwd(),
  },
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true, write: false, jsx: "automatic",
  // Authentication and uploads have separate fixtures. Probe the exact selected pin here.
  plugins: [{ name: "gallery-fixture", setup(plugin){
    plugin.onResolve({filter:/^@\/components\/(bugs|navigation|help)\/.+-dialog$/},args=>({path:args.path,namespace:"shell"}));
    plugin.onResolve({filter:/^(next\/(navigation|link)|@\/lib\/context\/app-context)$/},args=>({path:args.path,namespace:"shell"}));
    plugin.onLoad({filter:/.*/,namespace:"shell"},()=>({
      contents:'export const usePathname=()=>"/",useSearchParams=()=>new URLSearchParams(),useApp=()=>({visibleStudentDestinations:[]});export default "a";',
    }));
    plugin.onResolve({filter:/^next\/dynamic$/},()=>({path:"dynamic",namespace:"fixture"}));
    plugin.onLoad({filter:/.*/,namespace:"fixture"},()=>({
      contents:'export default () => ({facility,source}) => <output>{source+"-"+facility.id}</output>', loader:"jsx", resolveDir:process.cwd(),
    }));
  }}],
});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM||undefined,
  args:process.platform==="darwin"?["--use-angle=metal","--enable-gpu"]:[]});
try{
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport}),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    let loads=0;
    await page.route("**/*",route=>{
      const url=route.request().url();
      if(url==="http://127.0.0.1/")return route.fulfill({contentType:"text/html",
        body:'<!DOCTYPE html><style>body{margin:0}[data-radix-popper-content-wrapper]{z-index:3000!important;background:white}@media(max-width:767px){[data-visca-launch=header]{display:none}}dialog[aria-label="Visca Play mode"]{margin:0;border:0;padding:0;max-width:none;max-height:none;width:100vw;height:100dvh}visca-game{display:block;height:100%}.visca-player img{width:40px;height:40px}</style><div id="mount"></div>'});
      if(url==="http://127.0.0.1/visca-play/game.js"){
        loads++;
        return route.fulfill({path:resolve("public/visca-play/game.js"),contentType:"text/javascript"});
      }
      return route.abort();
    });
    try{
      await page.goto("http://127.0.0.1/");
      await page.addStyleTag({path:resolve("node_modules/leaflet/dist/leaflet.css")});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const mobile=viewport.width<768;
      const play=page.locator('[data-visca-launch="header"]');
      const menuPlay=page.locator('[data-visca-launch="settings"]');
      const settings=page.getByRole("button",{name:"Settings",exact:true});
      const pinSetting=page.getByRole("menuitemcheckbox",{name:"Show player pin"});
      const game=page.locator("visca-game");
      const state=()=>game.evaluate(el=>JSON.parse(el.render_game_to_text()));
      await play.waitFor({state:"attached"});
      assert.equal(await play.isVisible(),!mobile);
      assert.equal(loads,0);
      await page.click("#pin");
      const entry=await state();
      assert.equal(entry.building,"VSU New Library");
      assert.equal(await page.evaluate(()=>window.position()[2]),false);
      await page.click("#photos");
      await page.getByText("game-lib",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      await page.locator('dialog[aria-label="SmartMap photo missions"]').waitFor({state:"detached"});
      assert.equal((await state()).building,entry.building);
      await page.click("#tourExit");
      const marker=page.locator(".visca-player");
      await marker.waitFor();
      await page.waitForFunction(()=>!document.querySelector(".leaflet-pan-anim"));
      const [center,zoom,keys]=await page.evaluate(()=>window.position());
      assert.equal(zoom,18);assert.equal(keys,true);
      assert.ok(Math.abs(center.lng-124.792)>.0001);
      await settings.click();
      await pinSetting.waitFor();
      assert.equal(await menuPlay.count(),Number(mobile));
      assert.equal(await pinSetting.getAttribute("aria-checked"),"true");
      await pinSetting.click();
      await marker.waitFor({state:"detached"});
      assert.equal(await pinSetting.getAttribute("aria-checked"),"false");
      assert.equal(await page.evaluate(()=>localStorage.getItem("smartmap.show-player-pin.v1")),"false");
      await pinSetting.click();
      await marker.waitFor();
      await page.keyboard.press("Escape");
      await marker.click();
      const resumed=await state();
      assert.equal(resumed.mode,"explore");
      await page.click("#hudUpload");
      const picker=page.locator('dialog[aria-label="SmartMap photo missions"] select');
      await picker.waitFor();
      assert.equal(await picker.inputValue(),"");
      await picker.selectOption("lib");
      await page.getByText("game-lib",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      await picker.waitFor({state:"detached"});
      assert.ok(Math.abs(resumed.camera.yaw-entry.camera.yaw)<.0001);
      await game.evaluate(el=>el.exit());
      await marker.waitFor();
      await page.click("#nav");
      await marker.waitFor({state:"detached"});
      assert.equal(await play.count(),0);
      assert.equal(await page.isDisabled("#pin"),true);
      await page.click("#nav");
      if(mobile){
        await settings.click();
        await menuPlay.click();
      }else await play.click();
      assert.equal((await state()).mode,"explore");
      await page.click("#map");
      await page.getByText("Gate tour",{exact:true}).click();
      // Neither Library pin should be chosen for the Gate.
      await page.click("#photos");
      await picker.waitFor();
      assert.equal(await picker.inputValue(),"","a missing tour pin must not fall back to the nearest facility");
      assert.equal(await page.locator('dialog[aria-label="SmartMap photo missions"] output').count(),0);
      await picker.selectOption("lib");
      await page.getByText("game-lib",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      await picker.waitFor({state:"detached"});
      // Same name twice, a conflicting code, and the correct code at a distant location.
      for(const [code,lat] of [[null,10.74377],["OTHER",10.74377],["LIB",10.75]]){
        await game.evaluate((el,detail)=>el.dispatchEvent(new CustomEvent("visca-photos",{detail})),
          {code,lat,lng:124.79468,name:"University Library"});
        await picker.waitFor();
        assert.equal(await picker.inputValue(),"");
        assert.equal(await page.locator('dialog[aria-label="SmartMap photo missions"] output').count(),0);
        await page.keyboard.press("Escape");
        await picker.waitFor({state:"detached"});
      }
      await page.click("#tourName");
      await page.locator("#content input").fill("Annals");
      await page.locator(".directory button").first().click();
      await page.click("#photos");
      const photos=page.locator('dialog[aria-label="SmartMap photo missions"]');
      await photos.getByText(/no confirmed SmartMap pin/).waitFor();
      assert.equal(await photos.locator("select").inputValue(),"");
      assert.equal(await photos.locator("output").count(),0);
      await page.keyboard.press("Escape");
      await photos.waitFor({state:"detached"});
      assert.ok((await state()).building.includes("Annals"));
      await game.evaluate(el=>el.exit());
      await game.waitFor({state:"detached"});
      assert.equal(loads,1);
      assert.deepEqual(errors,[]);
      console.log(viewport.width,"pin, nested gallery, marker, heading, directions guard and lazy loading passed");
    }finally{if(errors.length)console.error(errors);await page.close()}
  }
}finally{await browser.close()}
