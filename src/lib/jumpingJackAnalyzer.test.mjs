import assert from "node:assert/strict";
import test from "node:test";
import { JumpingJackAnalyzer } from "./jumpingJackAnalyzer.ts";
const point = (x, y, visibility = 0.95) => ({ x, y, visibility, presence: visibility });
function pose(open, confidence = 0.95, armsOnly = false, legsOnly = false) {
  const points = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const side = (shoulder, hip, wrist, ankle, sign) => {
    points[shoulder] = point(0.5, 0.32, confidence); points[hip] = point(0.5, 0.55, confidence);
    points[wrist] = open && !legsOnly ? point(0.5 + sign * 0.1, 0.08, confidence) : point(0.5 + sign * 0.01, 0.52, confidence);
    points[ankle] = open && !armsOnly ? point(0.5 + sign * 0.24, 0.82, confidence) : point(0.5 + sign * 0.02, 0.82, confidence);
  };
  side(11, 23, 15, 27, -1); side(12, 24, 16, 28, 1);
  return points;
}
function cycle(analyzer, start = 0) {
  analyzer.processFrame(pose(false), start); analyzer.processFrame(pose(true), start + 250); analyzer.processFrame(pose(true), start + 600);
  analyzer.processFrame(pose(false), start + 1000);
  return analyzer.processFrame(pose(false), start + 1200);
}
test("counts only closed → open → closed jumping-jack cycles", () => {
  const analyzer = new JumpingJackAnalyzer();
  assert.equal(analyzer.processFrame(pose(false), 0).state, "CLOSED");
  assert.equal(analyzer.processFrame(pose(true), 250).state, "OPENING");
  assert.equal(analyzer.processFrame(pose(true), 600).state, "OPEN");
  assert.equal(analyzer.processFrame(pose(false), 1000).state, "CLOSING");
  const done = analyzer.processFrame(pose(false), 1200);
  assert.equal(done.reps, 1); assert.equal(done.feedback, "Rep complete");
});
test("partial arm or leg opening does not count", () => {
  const armsOnly = new JumpingJackAnalyzer(); armsOnly.processFrame(pose(false), 0);
  assert.equal(armsOnly.processFrame(pose(true, 0.95, true, false), 300).feedback, "Separate feet further");
  assert.equal(armsOnly.processFrame(pose(false), 900).reps, 0);
  const legsOnly = new JumpingJackAnalyzer(); legsOnly.processFrame(pose(false), 0);
  assert.equal(legsOnly.processFrame(pose(true, 0.95, false, true), 300).feedback, "Raise arms higher");
  assert.equal(legsOnly.processFrame(pose(false), 900).reps, 0);
});
test("holding the open position does not count without returning closed", () => {
  const analyzer = new JumpingJackAnalyzer(); analyzer.processFrame(pose(false), 0);
  for (let t = 250; t <= 3250; t += 250) analyzer.processFrame(pose(true), t);
  assert.equal(analyzer.processFrame(pose(true), 3500).reps, 0);
});
test("tracking loss clears the partial cycle and preserves completed reps", () => {
  const analyzer = new JumpingJackAnalyzer(); assert.equal(cycle(analyzer).reps, 1);
  analyzer.processFrame(pose(false), 1400); analyzer.processFrame(pose(true), 1500);
  const lost = analyzer.processFrame(undefined, 1600);
  assert.equal(lost.feedback, "Tracking temporarily lost"); assert.equal(lost.reps, 1);
  assert.equal(analyzer.processFrame(undefined, 3000).feedback, "Front view unavailable");
});
test("debounce rejects a rapid duplicate cycle", () => {
  const analyzer = new JumpingJackAnalyzer(); assert.equal(cycle(analyzer).reps, 1);
  analyzer.processFrame(pose(false), 1300); analyzer.processFrame(pose(true), 1350); analyzer.processFrame(pose(true), 1400);
  assert.equal(analyzer.processFrame(pose(false), 1450).reps, 1);
});
test("requires all target landmarks to remain visible", () => {
  assert.equal(new JumpingJackAnalyzer().processFrame(pose(false, 0.2), 0).tracking, "out_of_view");
});
