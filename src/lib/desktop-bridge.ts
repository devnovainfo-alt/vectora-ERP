type DesktopWindow = Window & {
  chrome?: {
    webview?: {
      postMessage: (message: unknown) => void;
    };
  };
};

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" &&
    navigator.userAgent.includes("VectoraDesktop/") &&
    Boolean((window as DesktopWindow).chrome?.webview);
}

export function sendDesktopMessage(message: Record<string, unknown>) {
  if (!isDesktopApp()) return;
  try {
    (window as DesktopWindow).chrome?.webview?.postMessage(message);
  } catch {
    // The desktop window may be closing.
  }
}
