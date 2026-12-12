// Run the actual SmartMap custom element from a synthetic same-origin page.
// No GPS, real accounts, real user photos, or network services are involved.
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const host=resolve(process.argv[2]),out=resolve(process.argv[3]||'dist/embedded');
const {chromium}=createRequire(join(host,'package.json'))('playwright');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM||undefined,
  args:process.platform==='darwin'?['--use-angle=metal','--enable-gpu']:[]});
try{
  mkdirSync(out,{recursive:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await page.route('**/*',r=>r.request().url()==='http://127.0.0.1/'?
    r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"></body>'}):r.abort());
  await page.goto('http://127.0.0.1/');
  await page.addScriptTag({path:join(host,'public/visca-play/game.js')});
  const game=page.locator('visca-game');
  const start=point=>page.evaluate(point=>{
    const el=document.createElement('visca-game');
    el.style.cssText='display:block;width:100vw;height:100dvh';
    Object.assign(el.dataset,point);
    el.addEventListener('visca-photos',e=>{window.target=e.detail});
    el.addEventListener('visca-exit',e=>{window.back=e.detail;el.remove()});
    document.body.append(el);
    if(!el.render_game_to_text)throw Error('Game startup failed');
  },point);
  const state=()=>game.evaluate(el=>JSON.parse(el.render_game_to_text()));
  const shot=async name=>{
    await page.waitForTimeout(240);
    await page.screenshot({path:join(out,name+'.jpg'),quality:90});
  };
  await start({lat:10.74377,lng:124.79468,pinCode:'LIB',pinName:'University Library'});
  assert.equal((await state()).building,'VSU New Library');
  await shot('library');
  await page.click('#sideView');await shot('doors');
  await page.click('#tourExit');
  const back=await page.evaluate(()=>window.back);
  assert.ok(back.portrait.startsWith('data:image/png;base64,'));
  await start({lat:10.74054,lng:124.78979,pinCode:'HOSTEL',pinName:'VSU Hostel'});
  assert.equal((await state()).building,'VSU Hostel');
  await shot('hostel-pin');
  await page.click('#photos');
  assert.equal(await page.evaluate(()=>window.target.code),'HOSTEL');
  await game.evaluate(el=>el.resume());
  await page.click('#tourExit');
  await start({lat:back.lat,lng:back.lng,heading:back.heading});
  const resumed=await state();
  assert.equal(resumed.mode,'explore');assert.equal(resumed.camera.yaw,back.heading);
  await shot('walk');
  await page.click('#hudUpload');
  assert.equal(await page.evaluate(()=>window.target.unmatched),true);
  await game.evaluate(el=>el.resume());
  const choose=label=>page.getByText(label,{exact:true}).click();
  await page.click('#games');await shot('menu');await choose('Visca Expedition');
  await shot('chapter');
  await page.getByText(/Carry the invitation/).click();
  await game.evaluate(el=>el.advanceTime(11500));
  assert.equal((await state()).mode,'result');
  await choose('Return to expedition');
  const earned=(await state()).season.progress;
  assert.ok(earned>0);
  await page.click('#close');
  await game.evaluate(el=>el.exit());
  await start({lat:back.lat,lng:back.lng,heading:back.heading});
  assert.equal((await state()).season.progress,earned);
  await page.click('#games');await choose('Library League');await shot('league');
  await page.click('#close');
  await page.click('#games');await choose('Drumline');
  assert.equal((await state()).beat.notes.length,147);
  await game.evaluate(el=>{el.advanceTime(20000);el.advanceTime(15000)});
  assert.equal((await state()).mode,'drumline');await shot('drums');
  await game.evaluate(el=>{el.advanceTime(30000);el.advanceTime(30000);el.advanceTime(16000)});
  assert.equal((await state()).mode,'result');
  assert.equal((await state()).season.progress,earned);
  await page.click('#close');
  await page.click('#map');await page.getByText('Gate tour',{exact:true}).click();await shot('gate');
  const lower=[['Waling-waling','waling'],['Sun Flower','sunflower'],['Hostel · Seafront','seafront'],
    ['Hostel · East wing','east'],['Ponce','ponce'],['ATI Cafeteria','cafeteria'],
    ['Continuing Education','cce'],['International House','ih']];
  const centers=[['Student Services Office','student'],['USSC office entrance','ussc'],
    ['Graduate School','grad'],['Hospitality','tourism'],['Fastfood','fastfood']];
  const district=[
    ['Upper Amphitheater','stage'],['VSU Apartelle','apartelle'],
    ['Regional Climate','climate'],['ATI Training','ati'],['NSTP Office','nstp'],
    ['Annals','annals'],['GSD Parking','garage'],['National Coconut','ncrc']
  ];
  for(const [query,slug] of process.argv.includes('--lower')?lower:process.argv.includes('--centers')?centers:process.argv.includes('--district')?district:[
    ...lower,...centers,
    ...district,
    ['Upper campus waiting','upper-shed'],['Lower campus waiting','lower-shed'],
    ['Upper highway','upper-cross'],['Lower highway','lower-cross'],
    ['Administration downhill','admin-wing'],['Gate island','island'],
    ['North end of Market','north-end'],['South end of Market','south-end'],
    ['University Avenue gazebo','gazebo'],['Market covered','passage'],['Rice research','rice'],
    ['Upper research fields','fields'],['Research screenhouses','screens'],['Sea Front Suite','suite'],
    ['Food Stalls (Bldg 2)','stalls'],['Beach Garden','ridge'],['Veterinary','vet'],
    ['VSU Administration Building','admin'],['Pangasugan · Athletic Oval','mount-oval'],['Pangasugan · Upper Gate','mount-gate'],['Gymnasium','gym'],['Oval-side Gym','gym-step'],['Advanced Research','aric'],
    ['Main Gate','lower'],['Root Crops','philroot'],['Mabolo','mabolo']
  ]){
    await page.click('#tourName');
    await page.locator('#content input').fill(query);
    const first=page.locator('.directory button').first();
    assert.ok(await first.count(),query);
    await first.click();
    const s=await state();
    if([...lower,...district].some(pair=>pair[1]===slug))assert.ok(s.building.includes(query),s.building);
    console.log(slug,s.building,s.player.x.toFixed(1),s.player.z.toFixed(1));
    await shot(slug);
    if(['seafront','east','ponce','cce','ih'].includes(slug)){
      await page.evaluate(()=>{window.target=null});
      await page.click('#photos');
      assert.equal(await page.evaluate(()=>window.target.unmatched),true,slug);
      await game.evaluate(el=>el.resume());
    }
    if(['stage','apartelle','student','fastfood'].includes(slug)){
      await page.click('#sideView');
      const alternate=await state();
      assert.equal(alternate.building,s.building);
      assert.ok(Math.hypot(s.player.x-alternate.player.x,s.player.z-alternate.player.z)>20);
      await shot(slug+'-reverse');
      await page.click('#sideView');
      assert.deepEqual((await state()).player,s.player);
    }
    if(slug.startsWith('mount')||slug==='ridge'){
      await page.click('#sideView');
      await shot(slug+'-close');
    }
  }
  await page.setViewportSize({width:390,height:844});
  for(const [query,slug] of [...lower.slice(0,3),['Student Services Office','student'],['College of Arts and Sciences','grad'],['Upper Amphitheater','stage'],['VSU Apartelle','apartelle'],['Regional Climate','climate'],['ATI Training','ati']]){
    await page.click('#tourName');await page.locator('#content input').fill(query);
    await page.locator('.directory button').first().click();
    assert.ok((await state()).building.includes(query));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot('phone-'+slug);
  }
  await page.click('#tourName');await page.locator('#content input').fill('New Library');
  await page.locator('.directory button').first().click();await shot('phone');
  await page.click('#walk');await shot('play-phone');
  await page.click('#hudUpload');
  assert.equal((await state()).mode,'photos');
  await game.evaluate(el=>el.resume());
  await page.click('#games');await choose('Visca Expedition');await shot('chapter-phone');
  await page.click('#close');
  await page.click('#games');await choose('Library League');await shot('league-phone');
  assert.ok(await page.locator('[data-start]').isVisible());
  await page.click('#close');
  await page.click('#exitGame');assert.equal(await game.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Embedded pin, portrait, heading, street views, portrait viewport and teardown passed.');
}finally{await browser.close()}
