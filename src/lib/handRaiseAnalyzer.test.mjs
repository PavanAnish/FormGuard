import assert from "node:assert/strict";
import test from "node:test";
import { HandRaiseAnalyzer } from "./handRaiseAnalyzer.ts";

const point = (x, y, confidence = 0.95) => ({ x, y, visibility: confidence, presence: confidence });

function handLandmarks({ leftRaised = false, rightRaised = false, leftVisible = true, rightVisible = true } = {}) {
  const landmarks = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  landmarks[11] = point(0.35, 0.4);
  landmarks[15] = leftVisible ? point(0.35, leftRaised ? 0.2 : 0.65) : point(0.35, 0.65, 0.1);
  landmarks[12] = point(0.65, 0.4);
  landmarks[16] = rightVisible ? point(0.65, rightRaised ? 0.2 : 0.65) : point(0.65, 0.65, 0.1);
  return landmarks;
}

test("counts one left-hand raise and lower cycle", () => {
  const analyzer = new HandRaiseAnalyzer();
  assert.equal(analyzer.processFrame(handLandmarks()).state, "LOWERED");
  const raised = analyzer.processFrame(handLandmarks({ leftRaised: true }));
  assert.equal(raised.state, "RAISED");
  assert.equal(raised.leftRaised, true);
  assert.equal(raised.rightRaised, false);
  assert.equal(raised.reps, 0);
  const lowered = analyzer.processFrame(handLandmarks());
  assert.equal(lowered.reps, 1);
  assert.equal(lowered.feedback, "Hand raise complete");
});

test("counts one right-hand raise and lower cycle", () => {
  const analyzer = new HandRaiseAnalyzer();
  analyzer.processFrame(handLandmarks());
  analyzer.processFrame(handLandmarks({ rightRaised: true }));
  const lowered = analyzer.processFrame(handLandmarks());
  assert.equal(lowered.rightRaised, false);
  assert.equal(lowered.reps, 1);
});

test("holding a hand raised does not create duplicate repetitions", () => {
  const analyzer = new HandRaiseAnalyzer();
  analyzer.processFrame(handLandmarks());
  analyzer.processFrame(handLandmarks({ leftRaised: true }));
  analyzer.processFrame(handLandmarks({ leftRaised: true }));
  analyzer.processFrame(handLandmarks({ leftRaised: true }));
  assert.equal(analyzer.processFrame(handLandmarks({ leftRaised: true })).reps, 0);
  assert.equal(analyzer.processFrame(handLandmarks()).reps, 1);
});

test("shows a tracking warning and discards an unfinished raise when a hand leaves frame", () => {
  const analyzer = new HandRaiseAnalyzer();
  analyzer.processFrame(handLandmarks());
  analyzer.processFrame(handLandmarks({ leftRaised: true }));
  const lost = analyzer.processFrame(handLandmarks({ leftVisible: false }));
  assert.equal(lost.tracking, "tracking_lost");
  assert.equal(lost.feedback, "Tracking temporarily lost");
  assert.equal(lost.reps, 0);
  assert.equal(analyzer.processFrame(handLandmarks()).reps, 0);
});

test("re-arms from lowered position after tracking returns, without an accidental count", () => {
  const analyzer = new HandRaiseAnalyzer();
  analyzer.processFrame(handLandmarks());
  analyzer.processFrame(handLandmarks({ rightRaised: true }));
  analyzer.processFrame(handLandmarks({ rightVisible: false }));
  const normal = analyzer.processFrame(handLandmarks());
  assert.equal(normal.state, "LOWERED");
  assert.equal(normal.reps, 0);
  analyzer.processFrame(handLandmarks({ rightRaised: true }));
  assert.equal(analyzer.processFrame(handLandmarks()).reps, 1);
});

test("suspending a session discards a partial raise cycle but preserves completed reps", () => {
  const analyzer = new HandRaiseAnalyzer();
  const initial = handLandmarks();
  const raised = handLandmarks({ leftRaised: true });
  analyzer.processFrame(initial);
  analyzer.processFrame(raised);
  analyzer.processFrame(initial);
  analyzer.processFrame(raised);
  assert.equal(analyzer.suspendTracking().reps, 1);
  analyzer.processFrame(initial);
  assert.equal(analyzer.processFrame(initial).reps, 1);
  analyzer.processFrame(raised);
  assert.equal(analyzer.processFrame(initial).reps, 2);
});

test("requires both shoulder-wrist pairs to have usable confidence", () => {
  const analyzer = new HandRaiseAnalyzer();
  const result = analyzer.processFrame(handLandmarks({ leftVisible: false, rightVisible: false }));
  assert.equal(result.tracking, "out_of_view");
  assert.equal(result.leftRaised, null);
  assert.equal(result.confidence, null);
});

test("counts consecutive raises once each, including both hands raised together", () => {
  const analyzer = new HandRaiseAnalyzer();
  analyzer.processFrame(handLandmarks());
  analyzer.processFrame(handLandmarks({ leftRaised: true, rightRaised: true }));
  assert.equal(analyzer.processFrame(handLandmarks()).reps, 1);
  analyzer.processFrame(handLandmarks({ rightRaised: true }));
  assert.equal(analyzer.processFrame(handLandmarks()).reps, 2);
});
