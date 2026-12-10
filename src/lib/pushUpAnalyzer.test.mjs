import assert from "node:assert/strict";
import test from "node:test";
import { PushUpAnalyzer } from "./pushUpAnalyzer.ts";

const point = (x, y, visibility = 0.95) => ({ x, y, visibility, presence: visibility });
function pose(elbowAngle, confidence = 0.95, bentLine = false) {
  const points = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const rad = elbowAngle * Math.PI / 180;
  points[11] = point(0.5, 0.35, confidence);
  points[13] = point(0.5, 0.5, confidence);
  points[15] = point(0.5 - Math.sin(rad) * 0.15, 0.5 - Math.cos(rad) * 0.15, confidence);
  points[23] = bentLine ? point(0.59, 0.43, confidence) : point(0.5, 0.43, confidence);
  points[27] = point(0.5, 0.58, confidence);
  return points;
}
function rep(analyzer, at = 0) {
  analyzer.processFrame(pose(175), at);
  analyzer.processFrame(pose(130), at + 200);
  analyzer.processFrame(pose(85), at + 500);
  analyzer.processFrame(pose(130), at + 800);
  return analyzer.processFrame(pose(175), at + 1200);
}

test("push-up counts only top → bent bottom → full top", () => {
  const analyzer = new PushUpAnalyzer();
  assert.equal(analyzer.processFrame(pose(175), 0).state, "TOP");
  assert.equal(analyzer.processFrame(pose(130), 200).state, "DESCENDING");
  assert.equal(analyzer.processFrame(pose(85), 500).state, "BOTTOM");
  assert.equal(analyzer.processFrame(pose(130), 800).state, "ASCENDING");
  const done = analyzer.processFrame(pose(175), 1200);
  assert.equal(done.reps, 1);
  assert.equal(done.feedback, "Rep complete");
});

test("partial elbow bend that returns to top does not count", () => {
  const analyzer = new PushUpAnalyzer();
  analyzer.processFrame(pose(175), 0);
  analyzer.processFrame(pose(130), 200);
  const returned = analyzer.processFrame(pose(175), 1000);
  assert.equal(returned.reps, 0);
  assert.equal(returned.feedback, "Incomplete elbow movement");
});

test("held positions do not count without completing the cycle", () => {
  const analyzer = new PushUpAnalyzer();
  analyzer.processFrame(pose(175), 0);
  for (let t = 200; t <= 3000; t += 200) analyzer.processFrame(pose(85), t);
  assert.equal(analyzer.processFrame(pose(85), 3200).reps, 0);
});

test("tracking loss clears the partial cycle and keeps completed reps", () => {
  const analyzer = new PushUpAnalyzer();
  assert.equal(rep(analyzer).reps, 1);
  analyzer.processFrame(pose(175), 1500);
  analyzer.processFrame(pose(130), 1600);
  const lost = analyzer.processFrame(undefined, 1700);
  assert.equal(lost.feedback, "Tracking temporarily lost");
  assert.equal(lost.reps, 1);
  assert.equal(analyzer.processFrame(undefined, 3000).feedback, "Side view unavailable");
});

test("duplicate top frames and too-fast follow-up cannot double count", () => {
  const analyzer = new PushUpAnalyzer();
  assert.equal(rep(analyzer).reps, 1);
  analyzer.processFrame(pose(175), 1300);
  analyzer.processFrame(pose(130), 1350);
  analyzer.processFrame(pose(85), 1400);
  analyzer.processFrame(pose(130), 1450);
  assert.equal(analyzer.processFrame(pose(175), 1500).reps, 1);
});

test("unavailable landmarks and visible body-line deviation are explicit", () => {
  const analyzer = new PushUpAnalyzer();
  assert.equal(analyzer.processFrame(pose(175, 0.2), 0).tracking, "out_of_view");
  assert.equal(analyzer.processFrame(pose(175, 0.95, true), 100).feedback, "Keep a straighter body line");
  const frontView = pose(175);
  frontView[12] = point(0.78, 0.35, 0.95);
  frontView[28] = point(0.62, 0.58, 0.95);
  assert.equal(analyzer.processFrame(frontView, 200).feedback, "Side view unavailable");
});
