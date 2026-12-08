import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  // Must be unique on the Play Store / App Store and can't change after the first upload.
  appId: 'app.repd.tracker',
  appName: 'REPD',
  webDir: 'dist',
  backgroundColor: '#09090b',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
  plugins: {
    SocialLogin: {
      // Only bundle what REPD uses: Google (and Sign in with Apple, required by the App Store alongside Google).
      providers: { google: true, apple: true, facebook: false, twitter: false },
      logLevel: 1,
    },
  },
}

export default config
