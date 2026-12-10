"use client";

import { useEffect, useRef } from "react";
import { shouldSpeakFeedback, type CoachingFeedback, type VoiceGateState } from "@/lib/coachingEngine";

export function useVoiceFeedback(enabled: boolean, feedback: CoachingFeedback): void {
  const gateRef = useRef<VoiceGateState>({ message: null, spokenAt: Number.NEGATIVE_INFINITY });

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    if (!enabled) {
      window.speechSynthesis.cancel();
      return;
    }

    const now = performance.now();
    if (!shouldSpeakFeedback(true, feedback, gateRef.current, now)) return;
    gateRef.current = { message: feedback.message, spokenAt: now };
    const utterance = new SpeechSynthesisUtterance(feedback.message);
    utterance.rate = 1;
    utterance.volume = 0.72;
    window.speechSynthesis.speak(utterance);
  }, [enabled, feedback]);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);
}
