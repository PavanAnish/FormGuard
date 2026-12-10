import assert from "node:assert/strict";
import test from "node:test";
import { BicepCurlAnalyzer } from "./bicepCurlAnalyzer.ts";

const point = (x, y, visibility = 0.95) => ({ x, y, visibility, presence: visibility });
function pose(angle, confidence = 0.95, upperArmMoved = false) {
  const points = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const radians = angle * Math.PI / 180;
  points[11] = point(0.5, 0.35, confidence);
  points[13] = point(upperArmMoved ? 0.7 : 0.5, 0.5, confidence);
  points[15] = point(points[13].x - Math.sin(radians) * 0.14, points[13].y - Math.cos(radians) * 0.14, confidence);
  points[23] = point(0.5, 0.6, confidence);
  return points;
}
function completeCurl(analyzer, start = 0) {
  analyzer.processFrame(pose(170), start);
  analyzer.processFrame(pose(120), start + 180);
  analyzer.processFrame(pose(55), start + 450);
  analyzer.processFrame(pose(110), start + 700);
  return analyzer.processFrame(pose(170), start + 1050);
}

test("counts only extended → flexed → fully extended curl cycles", () => {
  const analyzer = new BicepCurlAnalyzer();
  assert.equal(analyzer.processFrame(pose(170), 0).state, "EXTENDED");
  assert.equal(analyzer.processFrame(pose(120), 180).state, "CURLING");
  assert.equal(analyzer.processFrame(pose(55), 450).state, "FLEXED");
  assert.equal(analyzer.processFrame(pose(110), 700).state, "LOWERING");
  const done = analyzer.processFrame(pose(170), 1050);
  assert.equal(done.reps, 1);
  assert.equal(done.feedback, "Rep complete");
});

test("partial curl without the configured flexion does not count", () => {
  const analyzer = new BicepCurlAnalyzer();
  analyzer.processFrame(pose(170), 0);
  analyzer.processFrame(pose(120), 180);
  const returned = analyzer.processFrame(pose(170), 1000);
  assert.equal(returned.reps, 0);
  assert.equal(returned.feedback, "Incomplete elbow flexion");
});

test("holding at flexion does not count without returning to extension", () => {
  const analyzer = new BicepCurlAnalyzer();
  analyzer.processFrame(pose(170), 0);
  analyzer.processFrame(pose(120), 180);
  analyzer.processFrame(pose(55), 450);
  for (let t = 700; t <= 3200; t += 250) analyzer.processFrame(pose(55), t);
  assert.equal(analyzer.processFrame(pose(55), 3400).reps, 0);
});

test("tracking loss discards a partial curl but preserves completed reps", () => {
  const analyzer = new BicepCurlAnalyzer();
  assert.equal(completeCurl(analyzer).reps, 1);
  analyzer.processFrame(pose(170), 1400);
  analyzer.processFrame(pose(120), 1500);
  const lost = analyzer.processFrame(undefined, 1600);
  assert.equal(lost.feedback, "Tracking temporarily lost");
  assert.equal(lost.reps, 1);
  assert.equal(analyzer.processFrame(undefined, 3000).feedback, "Arm landmarks unavailable");
});

test("debounce prevents a rapid duplicate curl from counting", () => {
  const analyzer = new BicepCurlAnalyzer();
  assert.equal(completeCurl(analyzer).reps, 1);
  analyzer.processFrame(pose(170), 1250);
  analyzer.processFrame(pose(120), 1300);
  analyzer.processFrame(pose(55), 1350);
  analyzer.processFrame(pose(110), 1400);
  assert.equal(analyzer.processFrame(pose(170), 1450).reps, 1);
});

test("requires visible arm landmarks and reports excessive upper-arm movement", () => {
  const analyzer = new BicepCurlAnalyzer();
  assert.equal(analyzer.processFrame(pose(170, 0.2), 0).tracking, "out_of_view");
  assert.equal(analyzer.processFrame(pose(170, 0.95, true), 100).feedback, "Keep your upper arm steadier");
});
