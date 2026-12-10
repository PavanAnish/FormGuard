import assert from "node:assert/strict";
import test from "node:test";
import { LateralRaiseAnalyzer } from "./lateralRaiseAnalyzer.ts";

const point = (x, y, visibility = 0.95) => ({ x, y, visibility, presence: visibility });
function pose(elevationDegrees, confidence = 0.95, rightElevation = elevationDegrees) {
  const points = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const side = (shoulder, elbow, wrist, hip, degrees, sign) => {
    const radians = degrees * Math.PI / 180;
    points[shoulder] = point(0.4 + (sign === 1 ? 0.2 : 0), 0.35, confidence);
    points[hip] = point(0.4 + (sign === 1 ? 0.2 : 0), 0.62, confidence);
    points[elbow] = point(points[shoulder].x + sign * Math.sin(radians) * 0.16, 0.35 + Math.cos(radians) * 0.16, confidence);
    points[wrist] = point(points[elbow].x + sign * 0.04, points[elbow].y + 0.08, confidence);
  };
  side(11, 13, 15, 23, elevationDegrees, -1);
  side(12, 14, 16, 24, rightElevation, 1);
  return points;
}
function completeRaise(analyzer, start = 0) {
  analyzer.processFrame(pose(0), start);
  analyzer.processFrame(pose(90), start + 200);
  analyzer.processFrame(pose(90), start + 250);
  analyzer.processFrame(pose(90), start + 300);
  analyzer.processFrame(pose(0), start + 700);
  analyzer.processFrame(pose(0), start + 750);
  return analyzer.processFrame(pose(0), start + 800);
}

test("counts one bilateral arms-down → top → arms-down raise", () => {
  const analyzer = new LateralRaiseAnalyzer();
  assert.equal(analyzer.processFrame(pose(0), 0).state, "ARMS_DOWN");
  assert.equal(analyzer.processFrame(pose(90), 200).state, "ARMS_DOWN");
  assert.equal(analyzer.processFrame(pose(90), 250).state, "RAISING");
  assert.equal(analyzer.processFrame(pose(90), 300).state, "TOP_POSITION");
  assert.equal(analyzer.processFrame(pose(0), 700).state, "TOP_POSITION");
  assert.equal(analyzer.processFrame(pose(0), 750).state, "LOWERING");
  const done = analyzer.processFrame(pose(0), 800);
  assert.equal(done.reps, 1);
  assert.equal(done.feedback, "Rep complete");
});

test("partial raise that returns without reaching the top does not count", () => {
  const analyzer = new LateralRaiseAnalyzer();
  analyzer.processFrame(pose(0), 0);
  analyzer.processFrame(pose(55), 200);
  analyzer.processFrame(pose(55), 300);
  analyzer.processFrame(pose(55), 400);
  const returned = analyzer.processFrame(pose(0), 900);
  assert.equal(returned.reps, 0);
  assert.equal(returned.feedback, "Incomplete lateral raise.");
});

test("holding both arms at the top never counts without lowering", () => {
  const analyzer = new LateralRaiseAnalyzer();
  analyzer.processFrame(pose(0), 0);
  analyzer.processFrame(pose(90), 200);
  for (let timestamp = 250; timestamp <= 600; timestamp += 50) analyzer.processFrame(pose(90), timestamp);
  assert.equal(analyzer.processFrame(pose(90), 3250).reps, 0);
});

test("smooths repeated noisy angles and completes only after a full return", () => {
  const analyzer = new LateralRaiseAnalyzer({ smoothingAlpha: 0.5 });
  analyzer.processFrame(pose(0), 0);
  analyzer.processFrame(pose(78), 150);
  analyzer.processFrame(pose(86), 300);
  analyzer.processFrame(pose(81), 450);
  analyzer.processFrame(pose(88), 600);
  assert.equal(analyzer.processFrame(pose(0), 900).reps, 0);
  analyzer.processFrame(pose(0), 1050);
  assert.equal(analyzer.processFrame(pose(0), 1200).reps, 1);
});

test("tracking loss clears a partial raise and preserves completed repetitions", () => {
  const analyzer = new LateralRaiseAnalyzer();
  assert.equal(completeRaise(analyzer).reps, 1);
  analyzer.processFrame(pose(0), 1300);
  analyzer.processFrame(pose(60), 1400);
  const lost = analyzer.processFrame(undefined, 1500);
  assert.equal(lost.feedback, "Tracking temporarily lost");
  assert.equal(lost.reps, 1);
  assert.equal(analyzer.processFrame(undefined, 3000).feedback, "Unable to assess");
});

test("requires both arms and body landmarks and rejects a side-on camera view", () => {
  const analyzer = new LateralRaiseAnalyzer();
  assert.equal(analyzer.processFrame(pose(0, 0.2), 0).tracking, "out_of_view");
  const sideView = pose(0);
  sideView[12] = point(0.405, 0.35);
  sideView[14] = point(0.405, 0.5);
  sideView[16] = point(0.43, 0.58);
  sideView[24] = point(0.405, 0.62);
  assert.equal(analyzer.processFrame(sideView, 100).feedback, "Unable to assess");
});

test("reports left/right asymmetry and torso lean", () => {
  const analyzer = new LateralRaiseAnalyzer();
  analyzer.processFrame(pose(0), 0);
  analyzer.processFrame(pose(90, 0.95, 45), 200);
  assert.equal(analyzer.processFrame(pose(90, 0.95, 45), 250).feedback, "Keep both arms symmetrical.");
  const leaning = pose(0);
  leaning[11] = point(0.3, 0.35); leaning[12] = point(0.5, 0.35);
  leaning[23] = point(0.4, 0.62); leaning[24] = point(0.6, 0.62);
  assert.equal(new LateralRaiseAnalyzer().processFrame(leaning, 0).feedback, "Stand upright.");
});

test("resetSession clears count and state without reusing prior repetitions", () => {
  const analyzer = new LateralRaiseAnalyzer();
  assert.equal(completeRaise(analyzer).reps, 1);
  const reset = analyzer.resetSession();
  assert.equal(reset.state, "ARMS_DOWN");
  assert.equal(reset.reps, 0);
});
