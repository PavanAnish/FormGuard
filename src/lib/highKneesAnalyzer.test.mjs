import assert from "node:assert/strict";
import test from "node:test";
import { HighKneesAnalyzer } from "./highKneesAnalyzer.ts";

const pt=(x,y,v=.95)=>({x,y,visibility:v,presence:v});
function pose(side=null,v=.95){const p=Array.from({length:33},()=>pt(.5,.5,.1));p[23]=pt(.44,.42,v);p[24]=pt(.56,.42,v);p[25]=pt(.44,side==="left"?.30:.66,v);p[26]=pt(.56,side==="right"?.30:.66,v);p[27]=pt(.44,.88,v);p[28]=pt(.56,.88,v);return p;}
function lift(a,side,start){a.processFrame(pose(),start);a.processFrame(pose(side),start+100);a.processFrame(pose(side),start+250);a.processFrame(pose(side),start+400);return a.processFrame(pose(),start+600);}
test("counts alternating knee lifts only after each knee returns",()=>{const a=new HighKneesAnalyzer();assert.equal(lift(a,"left",0).leftReps,1);assert.equal(lift(a,"right",800).rightReps,1);assert.equal(a.processFrame(pose(),1500).reps,2);});
test("requires lift height and a return, and does not count a held knee",()=>{const a=new HighKneesAnalyzer();a.processFrame(pose(),0);for(let t=100;t<700;t+=100)a.processFrame(pose("left"),t);assert.equal(a.processFrame(pose("left"),1000).reps,0);const b=new HighKneesAnalyzer();b.processFrame(pose(),0);b.processFrame(pose("left"),100);assert.equal(b.processFrame(pose(),150).reps,0);});
test("tracking loss needs neutral reacquisition and rejects invisible landmarks",()=>{const a=new HighKneesAnalyzer();a.processFrame(pose(),0);a.processFrame(pose("left"),100);assert.equal(a.processFrame(undefined,150).reps,0);assert.equal(a.processFrame(pose("left"),200).tracking,"tracking_lost");assert.equal(a.processFrame(pose("left",.1),300).tracking,"out_of_view");});
test("a repeated same-side lift cannot duplicate a count; reset clears side counts",()=>{const a=new HighKneesAnalyzer();lift(a,"left",0);a.processFrame(pose("left"),800);a.processFrame(pose(),1200);assert.equal(a.processFrame(pose(),1300).leftReps,1);assert.equal(a.resetSession().leftReps,0);});
