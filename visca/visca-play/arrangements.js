export function drumSet(){
  const notes=[],sections=[]
  let t=2.5
  const ms=n=>Math.round(n*1000)/1000
  function play(title,step,phrase,rest){
    const bars=phrase.split(" ")
    sections.push({at:ms(t),title})
    for(const bar of bars){
      for(let i=0;i<bar.length;i++){
        if(bar[i]!==".") notes.push({t:ms(t+i*step),lane:bar[i]==="L"?0:1})
      }
      t+=bar.length*step
    }
    t+=rest
  }
  play("Gate Call",30/80,
    "L...R... L...R... R...L... R...L... L.R.L... R.L.R... L.R.L.R. L...R...",1.75)
  play("Oval Relay",30/96,
    "L.R.LR.. R.L.RL.. L..RL.R. R..LR.L. LR..LR.. RL..RL.. L.RL..R. R.LR..L. LR..L.R. L...R...",2.25)
  play("Seafront Swing",20/66,
    "L..R.. L.RL.. R..L.. R.LR.. L.RL.R L..R.. R.LR.L R..L.. LRL..R L..R.L RLR.L. R..L..",2.75)
  play("Pangasugan Finale",30/112,
    "L.R.LR.. R.L.RL.. L..RLR.. R..LRL.. LR.LR.L. RL.RL.R. LRL.R.L. RLR.L.R. L.RLR.LR L.R.L.R. LRLR..L. R.L.R...",1.2)
  return {notes,sections,end:ms(t)}
}

export const bookRounds=[
 {title:"Circulation Desk",hint:"Tap opposite each lean, release, then switch as it swings back."},
 {title:"Reading Room",hint:"Starts left. Counter each sway with a short tap."},
 {title:"Mezzanine",hint:"Two pushes each way. Recenter between pairs."},
 {title:"Last Return",hint:"Watch the quick reversals. Brake before center."} ]
const gusts=[
 [[1.8,1.6,16],[4.5,1.6,-18],[7.2,1.6,18],[10,1.8,-20]],
 [[1.5,1.7,-28],[4,1.6,30],[6.3,1.6,-32],[8.5,1.5,32],[10.8,1.7,-34]],
 [[1.2,1.2,40],[2.8,1.3,43],[5,1.2,-45],[6.6,1.3,-45],[8.9,1.2,46],[10.5,1.3,48]],
 [[1,1.8,-60],[3.1,1.1,52],[4.5,1.5,-60],[6.8,1,62],[8.1,1,64],[9.5,1.3,-66],[11.3,1.3,68]] ]
export function bookWind(round,t){
 if(!Number.isInteger(round)||round<0||round>=gusts.length||!Number.isFinite(t)||t<0||t>=14)return 0
 for(const [start,len,a] of gusts[round]){
  if(t<=start)return 0
  if(t<start+len)return a*Math.sin(Math.PI*(t-start)/len)**2
 }
 return 0
}
