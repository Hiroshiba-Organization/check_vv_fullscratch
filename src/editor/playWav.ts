export function playWav(wav: Blob, signal: AbortSignal, onEnded: () => void, onError: () => void) {
  const audio = new Audio();
  const url = URL.createObjectURL(wav);
  signal.addEventListener("abort", () => {
    audio.onended = audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    URL.revokeObjectURL(url);
  }, { once: true });
  audio.onended = onEnded;
  audio.onerror = onError;
  audio.src = url;
  return audio.play();
}
