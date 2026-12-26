import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.studygenie.app",
  appName: "StudyGenie",
  webDir: ".output/public",
  server: {
    androidScheme: "http",
    cleartext: true,
  },
  plugins: {
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
    },
  },
};

export default config;
