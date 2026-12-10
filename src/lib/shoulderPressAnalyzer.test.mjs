import assert from "node:assert/strict";
import test from "node:test";
import { ShoulderPressAnalyzer } from "./shoulderPressAnalyzer.ts";

const pt=(x,y,v=.95)=>({x,y,visibility:v,presence:v});
function pose(top=false,v=.95){const p=Array.from({length:33},()=>pt(.5,.5,.1));for(const [s,e,w,h,sign] of [[11,13,15,23,-1],[12,14,16,24,1]]){const x=.5+sign*.1;p[s]=pt(x,.35,v);p[h]=pt(x,.62,v);if(top){p[e]=pt(x,.22,v);p[w]=pt(x,.06,v);}else{p[e]=pt(x,.45,v);p[w]=pt(x+sign*.1,.35,v);}}return p;}
function fullPress(a,start=0){a.processFrame(pose(),start);for(let t=start+100;t<=start+500;t+=100)a.processFrame(pose(true),t);for(let t=start+600;t<=start+1000;t+=100)a.processFrame(pose(),t);return a.processFrame(pose(),start+1100);}
test("counts a complete shoulder level → overhead → shoulder level press",()=>{const a=new ShoulderPressAnalyzer();assert.equal(fullPress(a).reps,1);});
test("does not count a partial press or a held overhead position",()=>{const a=new ShoulderPressAnalyzer();a.processFrame(pose(),0);a.processFrame(pose(true),100);assert.equal(a.processFrame(pose(),900).reps,0);const b=new ShoulderPressAnalyzer();b.processFrame(pose(),0);for(let t=100;t<900;t+=100)b.processFrame(pose(true),t);assert.equal(b.processFrame(pose(true),3000).reps,0);});
test("tracking loss discards a partial press and low visibility is unavailable",()=>{const a=new ShoulderPressAnalyzer();a.processFrame(pose(),0);a.processFrame(pose(true),100);assert.equal(a.processFrame(undefined,200).reps,0);assert.equal(a.processFrame(pose(false,.2),300).tracking,"out_of_view");});
test("debounces duplicate presses and reset clears only the analyzer session",()=>{const a=new ShoulderPressAnalyzer();fullPress(a);a.processFrame(pose(),1150);for(let t=1200;t<=1550;t+=100)a.processFrame(pose(true),t);for(let t=1600;t<=1950;t+=100)a.processFrame(pose(),t);assert.equal(a.processFrame(pose(),2000).reps,1);assert.equal(a.resetSession().reps,0);});
