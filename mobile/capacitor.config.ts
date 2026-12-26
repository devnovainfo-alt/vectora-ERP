import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = (process.env.VECTORA_ERP_URL || "https://vectora-erp-taupe.vercel.app").replace(/\/$/, "");
const isHttp = serverUrl.startsWith("http://");

const config: CapacitorConfig = {
  appId: "digital.vectora.erp",
  appName: "Vectora ERP",
  webDir: "www",
  server: {
    url: serverUrl,
    cleartext: isHttp,
    androidScheme: "https",
    allowNavigation: [
      "vectora-erp-taupe.vercel.app",
      "*.vercel.app",
      "localhost",
      "127.0.0.1",
      "10.0.2.2",
    ],
  },
  android: {
    allowMixedContent: isHttp,
    appendUserAgent: "VectoraERPApp/1.0.0",
  },
  ios: {
    appendUserAgent: "VectoraERPApp/1.0.0",
    contentInset: "automatic",
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: "#080b11",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#080b11",
    },
  },
};

export default config;
