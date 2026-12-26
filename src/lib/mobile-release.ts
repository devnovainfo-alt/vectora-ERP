export const MOBILE_NATIVE_VERSION = "1.0.0";

export type MobilePlatform = "android" | "ios";

export interface MobileReleaseInfo {
  contentRevision: string;
  minNativeVersion: Record<MobilePlatform, string>;
  latestNativeVersion: Record<MobilePlatform, string>;
  androidApkUrl: string | null;
  iosStoreUrl: string | null;
}

export function compareSemver(left: string, right: string): number {
  const parse = (value: string) =>
    value
      .split(".")
      .map((part) => Number.parseInt(part.replace(/[^0-9].*$/, ""), 10))
      .map((part) => (Number.isFinite(part) ? part : 0));

  const a = parse(left);
  const b = parse(right);
  const length = Math.max(a.length, b.length, 3);

  for (let index = 0; index < length; index += 1) {
    const delta = (a[index] || 0) - (b[index] || 0);
    if (delta !== 0) return delta > 0 ? 1 : -1;
  }

  return 0;
}
