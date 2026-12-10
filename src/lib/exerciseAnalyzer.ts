/** Common contract for independent exercise analyzers consuming shared pose frames. */
export interface ExerciseAnalyzer<TAnalysis> {
  processFrame(landmarks: readonly ({ x: number; y: number; visibility?: number; presence?: number } | undefined)[] | undefined, timestampMs: number, aspectRatio?: number): TAnalysis;
  resetTracking(): TAnalysis;
  resetSession(): TAnalysis;
}
