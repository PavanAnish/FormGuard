import assert from "node:assert/strict";
import test from "node:test";
import { CalfRaiseAnalyzer } from "./calfRaiseAnalyzer.ts";

const pt=(x,y,v=.95)=>({x,y,visibility:v,presence:v});
function pose(raised=false,v=.95){const p=Array.from({length:33},()=>pt(.5,.5,.1));p[23]=pt(.495,.35,v);p[24]=pt(.505,.35,v);for(const [k,a,h,f,x] of [[25,27,29,31,.495],[26,28,30,32,.505]]){p[k]=pt(x,.58,v);p[a]=pt(x,raised?.76:.82,v);p[h]=pt(x,raised?.75:.835,v);p[f]=pt(x+.075,raised?.78:.84,v);}return p;}
function calibrated(a){for(let t=0;t<1200;t+=100)a.processFrame(pose(),t);}
function fullRep(a,start=1300){for(let t=start;t<start+500;t+=100)a.processFrame(pose(true),t);for(let t=start+500;t<start+1000;t+=100)a.processFrame(pose(),t);return a.processFrame(pose(),start+1000);}
test("counts a complete calibrated bilateral heel raise and lower",()=>{const a=new CalfRaiseAnalyzer();calibrated(a);assert.equal(fullRep(a).reps,1);});
test("does not count a partial heel movement or a held raised position",()=>{const a=new CalfRaiseAnalyzer();calibrated(a);a.processFrame(pose(true),1300);assert.equal(a.processFrame(pose(),1600).reps,0);const b=new CalfRaiseAnalyzer();calibrated(b);for(let t=1300;t<2200;t+=100)b.processFrame(pose(true),t);assert.equal(b.processFrame(pose(true),3000).reps,0);});
test("tracking loss discards the partial movement and low visibility is unavailable",()=>{const a=new CalfRaiseAnalyzer();calibrated(a);a.processFrame(pose(true),1300);assert.equal(a.processFrame(undefined,1400).reps,0);assert.equal(a.processFrame(pose(false,.1),1500).feedback,"Unable to assess heel movement");});
test("prevents rapid duplicate counts and reset clears calibration and reps",()=>{const a=new CalfRaiseAnalyzer();calibrated(a);fullRep(a);const n=fullRep(a,2500);assert.equal(n.reps,1);assert.equal(a.resetSession().reps,0);assert.equal(a.processFrame(pose(),3000).feedback,"Hold a steady standing position to assess your feet.");});
