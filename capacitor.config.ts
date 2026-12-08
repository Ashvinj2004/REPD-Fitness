import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  // Must be unique on the Play Store / App Store and can't change after the first upload.
  appId: 'app.repd.tracker',
  appName: 'REPD',
  webDir: 'dist',
  backgroundColor: '#09090b',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
}

export default config
