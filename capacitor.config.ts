import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.andersoncustodio.pa2',
  appName: 'PA2',
  webDir: 'dist',
  plugins: {
    // Native HTTP is not subject to browser CORS, which lets the app read quote APIs that block browsers.
    CapacitorHttp: { enabled: true }
  }
};

export default config;
