import assert from "node:assert/strict";
import test from "node:test";
import { calculateAngle } from "./angleCalculator.ts";
import { SquatAnalyzer, selectSquatSide } from "./squatAnalyzer.ts";

const point = (x, y, confidence = 0.95) => ({ x, y, visibility: confidence, presence: confidence });

function landmarksForAngle(degrees, confidence = 0.95, side = "left") {
  const landmarks = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const indexes = side === "left" ? [23, 25, 27] : [24, 26, 28];
  const radians = (degrees * Math.PI) / 180;
  landmarks[indexes[0]] = point(0.5 + Math.sin(radians) * 0.1, 0.5 + Math.cos(radians) * 0.1, confidence);
  landmarks[indexes[1]] = point(0.5, 0.5, confidence);
  landmarks[indexes[2]] = point(0.5, 0.6, confidence);
  return landmarks;
}

function playRep(analyzer, startAt, { fast = false } = {}) {
  const step = (angle, time) => analyzer.processFrame(landmarksForAngle(angle), time);
  step(175, startAt);
  step(140, startAt + (fast ? 80 : 180));
  step(95, startAt + (fast ? 150 : 420));
  step(130, startAt + (fast ? 230 : 700));
  return step(175, startAt + (fast ? 500 : 1100));
}

test("calculates knee angles in degrees and rejects invalid points", () => {
  const confidence = 0.9;
  assert.equal(Math.round(calculateAngle(point(0, -1, confidence), point(0, 0, confidence), point(1, 0, confidence))), 90);
  assert.equal(Math.round(calculateAngle(point(0, -1, confidence), point(0, 0, confidence), point(0, 1, confidence))), 180);
  assert.equal(calculateAngle(undefined, point(0, 0, confidence), point(1, 0, confidence)), null);
  assert.equal(calculateAngle(point(0, -1, 0.2), point(0, 0, confidence), point(1, 0, confidence)), null);
  assert.equal(calculateAngle(point(0, 0, confidence), point(0, 0, confidence), point(1, 0, confidence)), null);
});

test("selects the higher confidence visible side instead of averaging sides", () => {
  const landmarks = landmarksForAngle(165, 0.7, "left");
  const right = landmarksForAngle(125, 0.92, "right");
  for (const index of [24, 26, 28]) landmarks[index] = right[index];
  const selected = selectSquatSide(landmarks);
  assert.equal(selected?.side, "right");
  assert.ok(Math.abs(calculateAngle(selected.hip, selected.knee, selected.ankle) - 125) < 0.01);
});

test("follows STANDING → DESCENDING → BOTTOM → ASCENDING → STANDING and counts once", () => {
  const analyzer = new SquatAnalyzer();
  assert.equal(analyzer.processFrame(landmarksForAngle(175), 0).state, "STANDING");
  assert.equal(analyzer.processFrame(landmarksForAngle(140), 180).state, "DESCENDING");
  assert.equal(analyzer.processFrame(landmarksForAngle(95), 420).state, "BOTTOM");
  assert.equal(analyzer.processFrame(landmarksForAngle(130), 700).state, "ASCENDING");
  const completed = analyzer.processFrame(landmarksForAngle(175), 1100);
  assert.equal(completed.state, "STANDING");
  assert.equal(completed.reps, 1);
  assert.equal(completed.feedback, "Rep complete");
});

test("does not count an incomplete squat that never reaches the bottom", () => {
  const analyzer = new SquatAnalyzer();
  analyzer.processFrame(landmarksForAngle(175), 0);
  assert.equal(analyzer.processFrame(landmarksForAngle(140), 200).state, "DESCENDING");
  const returned = analyzer.processFrame(landmarksForAngle(160), 1100);
  assert.equal(returned.state, "STANDING");
  assert.equal(returned.reps, 0);
});

test("rejects a fast movement shorter than the minimum rep duration", () => {
  const analyzer = new SquatAnalyzer();
  analyzer.processFrame(landmarksForAngle(175), 0);
  analyzer.processFrame(landmarksForAngle(140), 80);
  analyzer.processFrame(landmarksForAngle(95), 150);
  analyzer.processFrame(landmarksForAngle(130), 230);
  const returned = analyzer.processFrame(landmarksForAngle(175), 500);
  assert.equal(returned.reps, 0);
});

test("tracking loss warns, clears the partial movement, and preserves completed reps", () => {
  const analyzer = new SquatAnalyzer();
  const completed = playRep(analyzer, 0);
  assert.equal(completed.reps, 1);
  analyzer.processFrame(landmarksForAngle(175), 1900);
  analyzer.processFrame(landmarksForAngle(140), 2000);
  const lost = analyzer.processFrame(undefined, 2050);
  assert.equal(lost.feedback, "Tracking temporarily lost");
  assert.equal(lost.kneeAngle, null);
  assert.equal(lost.state, "STANDING");
  assert.equal(lost.reps, 1);
  const gone = analyzer.processFrame(undefined, 3300);
  assert.equal(gone.feedback, "Move fully into camera view");
});

test("debounces duplicate counts during a too-rapid follow-up movement", () => {
  const analyzer = new SquatAnalyzer();
  const first = playRep(analyzer, 0);
  assert.equal(first.reps, 1);
  const second = playRep(analyzer, 1450, { fast: true });
  assert.equal(second.reps, 1);
});

test("counts repeated consecutive valid squats", () => {
  const analyzer = new SquatAnalyzer();
  assert.equal(playRep(analyzer, 0).reps, 1);
  assert.equal(playRep(analyzer, 1900).reps, 2);
  assert.equal(playRep(analyzer, 3800).reps, 3);
});

test("pauses with a camera-view warning when neither side is confident", () => {
  const analyzer = new SquatAnalyzer();
  const invalid = analyzer.processFrame(landmarksForAngle(175, 0.2), 0);
  assert.equal(invalid.tracking, "out_of_view");
  assert.equal(invalid.feedback, "Move fully into camera view");
  assert.equal(invalid.kneeAngle, null);
});
