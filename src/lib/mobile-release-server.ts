import { MOBILE_NATIVE_VERSION, type MobileReleaseInfo } from "@/lib/mobile-release";

export function getMobileReleaseInfo(): MobileReleaseInfo {
  const contentRevision =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VECTORA_CONTENT_REVISION ||
    "local";

  return {
    contentRevision,
    minNativeVersion: {
      android: process.env.VECTORA_MIN_ANDROID_VERSION || MOBILE_NATIVE_VERSION,
      ios: process.env.VECTORA_MIN_IOS_VERSION || MOBILE_NATIVE_VERSION,
    },
    latestNativeVersion: {
      android: process.env.VECTORA_LATEST_ANDROID_VERSION || MOBILE_NATIVE_VERSION,
      ios: process.env.VECTORA_LATEST_IOS_VERSION || MOBILE_NATIVE_VERSION,
    },
    androidApkUrl: process.env.VECTORA_ANDROID_APK_URL || null,
    iosStoreUrl: process.env.VECTORA_IOS_STORE_URL || null,
  };
}
