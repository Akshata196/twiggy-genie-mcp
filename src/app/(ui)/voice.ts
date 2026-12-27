"use client";

// Browser voice: speech-to-text fills the chat box, text-to-speech reads replies. Nothing is sent from here.
import { useEffect, useRef, useState } from "react";

export type VoiceLang = "en-IN" | "hi-IN";

const MIC_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings, or type instead.",
  "service-not-allowed": "Voice input is not allowed in this browser. Please type instead.",
  "audio-capture": "No microphone was found.",
  "no-speech": "I did not hear anything. Try again.",
  "language-not-supported": "Your browser does not support voice input in this language.",
};

export function useVoice(onHeard: (text: string) => void) {
  const [lang, setLang] = useState<VoiceLang>("en-IN");
  const [canListen, setCanListen] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<any>(null);
  // A ref, because speak() is called at the end of a reply that started before the latest toggle.
  const speech = useRef({ on: false, lang: "en-IN" as VoiceLang });
  speech.current = { on: readAloud, lang };

  // Checked after mount, since the server has no window.
  useEffect(() => {
    const w = window as any;
    setCanListen(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    setCanSpeak("speechSynthesis" in window);
    return () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  /** Drops the recording and stops any reading. */
  function quiet() {
    recognition.current?.abort();
    recognition.current = null;
    setListening(false);
    window.speechSynthesis?.cancel();
  }

  function toggleMic() {
    if (listening) return recognition.current?.stop(); // keeps what was heard so far
    quiet(); // so the mic does not hear the reply being read
    setError("");
    const w = window as any;
    const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    const r = new Recognition();
    r.lang = lang;
    r.onresult = (e: any) => onHeard(e.results[0][0].transcript);
    r.onerror = (e: any) => {
      if (e.error !== "aborted") setError(MIC_ERRORS[e.error] ?? "Voice input failed. Please type instead.");
    };
    r.onend = () => {
      if (recognition.current === r) setListening(false);
    };
    recognition.current = r;
    r.start();
    setListening(true);
  }

  function toggleReadAloud(on: boolean) {
    setReadAloud(on);
    if (!on) window.speechSynthesis.cancel();
  }

  function speak(text: string) {
    if (!speech.current.on || !text.trim()) return;
    // Markdown symbols and links would be read out letter by letter.
    const plain = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#`|>]/g, " ");
    const utterance = new SpeechSynthesisUtterance(plain);
    utterance.lang = speech.current.lang;
    window.speechSynthesis.speak(utterance);
  }

  return { lang, setLang, canListen, canSpeak, listening, readAloud, toggleReadAloud, toggleMic, speak, quiet, error };
}
