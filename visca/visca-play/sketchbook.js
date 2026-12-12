import {distance} from './activities.js';
import {steer} from './festival.js';

// Waypoints taken from the mapped pavement with one metre of collision clearance.
// These are in-game routes. They don't give real-world walking directions.
const waypoints=[
  [[24,-10]],
  [[47,-18],[92,-28],[134,-49],[174,-69],[193,-40],[215,1],[235,28],[257,68],[258,87]],
  [[298,111],[308,118],[348,120],[392,136],[410,162],[456,165],[501,168],[550,169],[550,167],[578,130],[598,130]]
];
const story=[
  ['upper-main','Between the pillars','Opening day is tomorrow. Someone left a sketchbook on the grass. Two white pillars frame a faint pencil circle.','What belongs between the pillars?',['A square window','A round seal','A pointed arch'],1,'The missing seal completes the gate. A page flutters loose.'],
  ['b-1052839759','Leaning lines','The page has two pairs of slanting pencil lines under a color swatch. Find where the lines hold up a porch.','What color is the panel above the entrance?',['Blue','Gold','Green'],2,'The Library comes into focus. The next page smells of fresh-cut grass.'],
  ['b-191787031','The last outline','An oval and a smear of terracotta. Stand on the running field and look back at the roof.','How do the roof edges meet?',['Four slopes meet a ridge','A flat slab','A round dome'],0,'The Gymnatorium fills the last page. The first-years have their illustrated guide for opening day.']
];
export const chapters=story.map(([id,title,clue,question,choices,answer,reveal],i)=>({
  id,title,clue,question,choices,answer,reveal,path:waypoints[i].map(([x,z])=>({x,z}))
}));
export const newWalk=()=>({kind:'trail',stage:0,next:0,score:0,mistakes:0,reading:true});
export function follow(run,p,camera,dt){
  const path=chapters[run.stage].path;
  while(run.next<path.length-1&&distance(p,path[run.next])<2.4)run.next++;
  const at=path[run.next];
  if(run.next===path.length-1&&distance(p,at)<3.1){run.reading=true;return}
  steer(camera,p,at,dt);
}
export function answerSketch(run,choice){
  if(!run.reading||run.stage>=chapters.length)return;
  if(choice!==chapters[run.stage].answer){run.mistakes++;return false}
  run.score+=Math.max(100,300-run.mistakes*100);
  run.stage++;run.next=0;run.reading=false;run.mistakes=0;
  return true;
}
