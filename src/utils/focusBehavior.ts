export function shouldAutoFocusForDesktop(): boolean {
  if (typeof window === 'undefined') return true;

  const hasCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return window.innerWidth >= 900 && !hasCoarsePointer;
}
