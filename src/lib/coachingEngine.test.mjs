import assert from "node:assert/strict";
import test from "node:test";
import { CoachingEngine, shouldSpeakFeedback } from "./coachingEngine.ts";
import { HandRaiseAnalyzer } from "./handRaiseAnalyzer.ts";
import { SquatAnalyzer } from "./squatAnalyzer.ts";

const point = (x, y, confidence = 0.95) => ({ x, y, visibility: confidence, presence: confidence });

function squatLandmarks(degrees, confidence = 0.95) {
  const landmarks = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  const radians = (degrees * Math.PI) / 180;
  landmarks[23] = point(0.5 + Math.sin(radians) * 0.1, 0.5 + Math.cos(radians) * 0.1, confidence);
  landmarks[25] = point(0.5, 0.5, confidence);
  landmarks[27] = point(0.5, 0.6, confidence);
  return landmarks;
}

function runMeasuredSquat(analyzer, coach, startAt, bottomAngle) {
  const frame = (angle, offset) => {
    const result = analyzer.processFrame(squatLandmarks(angle), startAt + offset);
    return coach.consumeSquat(result, 1000 + startAt + offset);
  };
  frame(175, 0);
  frame(140, 180);
  frame(bottomAngle, 420);
  frame(130, 700);
  return frame(175, 1100);
}

test("missing landmarks and poor visibility produce tracking feedback", () => {
  const coach = new CoachingEngine("squat");
  const analyzer = new SquatAnalyzer();
  assert.equal(coach.consumeSquat(analyzer.processFrame(undefined, 0), 0).feedback.category, "tracking");
  const poorVisibility = analyzer.processFrame(squatLandmarks(135, 0.2), 100);
  const result = coach.consumeSquat(poorVisibility, 100);
  assert.equal(result.feedback.category, "tracking");
  assert.doesNotMatch(result.feedback.message, /descend|depth|rep completed/i);
});

test("uses completed squat outputs to measure the bottom knee angle", () => {
  const coach = new CoachingEngine("squat");
  const completed = runMeasuredSquat(new SquatAnalyzer(), coach, 0, 94);
  assert.equal(completed.feedback.category, "positive");
  assert.equal(completed.consistency.measuredReps, 1);
  assert.ok(Math.abs(completed.consistency.averageBottomAngleDegrees - 94) < 0.01);
  assert.equal(completed.alignment, "Alignment unavailable");
});

test("compares depth across reps and computes a consistency trend", () => {
  const coach = new CoachingEngine("squat");
  const analyzer = new SquatAnalyzer();
  runMeasuredSquat(analyzer, coach, 0, 96);
  const second = runMeasuredSquat(analyzer, coach, 1800, 88);
  assert.equal(second.consistency.measuredReps, 2);
  assert.ok(Math.abs(second.consistency.averageBottomAngleDegrees - 92) < 0.01);
  assert.ok(Math.abs(second.consistency.depthDifferenceDegrees - 8) < 0.01);
  assert.equal(second.consistency.trend, "building_baseline");
  const third = runMeasuredSquat(analyzer, coach, 3600, 92);
  assert.ok(Math.abs(third.consistency.averageBottomAngleDegrees - 92) < 0.01);
  assert.ok(Math.abs(third.consistency.depthDifferenceDegrees - 4) < 0.01);
  assert.equal(third.consistency.trend, "more_consistent");
});

test("does not coach from a low-confidence knee measurement", () => {
  const coach = new CoachingEngine("squat");
  const result = coach.consumeSquat({
    state: "DESCENDING", reps: 0, kneeAngle: 130, confidence: 0.35, side: "left",
    tracking: "tracked", feedback: "Descend further",
  }, 100);
  assert.equal(result.feedback.category, "tracking");
  assert.doesNotMatch(result.feedback.message, /depth|descend/i);
});

test("incomplete reps get movement feedback and do not enter measured depth", () => {
  const coach = new CoachingEngine("squat");
  coach.consumeSquat({ state: "DESCENDING", reps: 0, kneeAngle: 140, confidence: 0.9, side: "left", tracking: "tracked", feedback: "Squat movement detected" }, 100);
  const result = coach.consumeSquat({ state: "STANDING", reps: 0, kneeAngle: 170, confidence: 0.9, side: "left", tracking: "tracked", feedback: "Standing ready" }, 600);
  assert.equal(result.feedback.category, "movement");
  assert.match(result.feedback.message, /incomplete/i);
  assert.equal(result.consistency.averageBottomAngleDegrees, null);
});

test("camera positioning feedback applies when tracking is usable but weak", () => {
  const coach = new CoachingEngine("squat");
  const result = coach.consumeSquat({
    state: "DESCENDING", reps: 0, kneeAngle: 140, confidence: 0.6, side: "left",
    tracking: "tracked", feedback: "Squat movement detected",
  }, 100);
  assert.equal(result.feedback.category, "camera");
  assert.match(result.feedback.message, /camera|visibility/i);
});

test("tracking warnings outrank movement messages and repeat events are suppressed", () => {
  const coach = new CoachingEngine("squat", 2000);
  const descending = { state: "DESCENDING", reps: 0, kneeAngle: 130, confidence: 0.9, side: "left", tracking: "tracked", feedback: "Squat movement detected" };
  const first = coach.consumeSquat(descending, 0);
  const eventId = first.feedback.eventId;
  for (let time = 33; time <= 990; time += 33) coach.consumeSquat(descending, time);
  assert.equal(coach.snapshot().feedback.eventId, eventId);
  const trackingLost = coach.consumeSquat({ ...descending, state: "STANDING", kneeAngle: null, confidence: null, side: null, tracking: "tracking_lost" }, 1000);
  assert.equal(trackingLost.feedback.category, "tracking");
  assert.equal(trackingLost.feedback.priority, 1);
});

test("voice gate honors OFF, duplicate messages, and its cooldown", () => {
  const feedback = { category: "movement", message: "Return to standing", priority: 3, eventId: 2 };
  const empty = { message: null, spokenAt: Number.NEGATIVE_INFINITY };
  assert.equal(shouldSpeakFeedback(false, feedback, empty, 10000), false);
  assert.equal(shouldSpeakFeedback(true, feedback, empty, 10000), true);
  assert.equal(shouldSpeakFeedback(true, feedback, { message: feedback.message, spokenAt: 10000 }, 20000), false);
  assert.equal(shouldSpeakFeedback(true, feedback, { message: "Other message", spokenAt: 10000 }, 12000), false);
  assert.equal(shouldSpeakFeedback(true, feedback, { message: "Other message", spokenAt: 10000 }, 18000), true);
});

test("HandRaise mode gives tracking feedback without squat-specific coaching", () => {
  const coach = new CoachingEngine("handraise");
  const analyzer = new HandRaiseAnalyzer();
  const landmarks = Array.from({ length: 33 }, () => point(0.5, 0.5, 0.1));
  landmarks[11] = point(0.35, 0.4);
  landmarks[15] = point(0.35, 0.65);
  landmarks[12] = point(0.65, 0.4);
  landmarks[16] = point(0.65, 0.65);
  const tracked = coach.consumeHandRaise(analyzer.processFrame(landmarks), 100);
  assert.equal(tracked.feedback.category, "test_mode");
  assert.match(tracked.feedback.message, /handraise tracking active/i);
  assert.doesNotMatch(tracked.feedback.message, /squat|knee|depth/i);
  const missing = coach.consumeHandRaise(analyzer.processFrame(undefined), 200);
  assert.equal(missing.feedback.category, "tracking");
});
