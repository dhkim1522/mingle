import type { CapacitorConfig } from '@capacitor/cli'
import { KeyboardResize } from '@capacitor/keyboard'
import { server, version } from './shell.mjs'

const config: CapacitorConfig = {
  appId: 'app.mingle.dev',
  appName: '밍글',
  webDir: 'www',
  server: {
    // The server's own screens open here. Every other address goes to the default browser.
    // `/admin` and `/login` are the app too, so the path stays out of `url`.
    url: server,
    appStartPath: '/app',
    errorPath: 'index.html',
  },
  // The server keeps the login for 30 days only when it sees this name.
  android: { appendUserAgent: `MingleApp/${version} (android)`, includePlugins: [] },
  ios: {
    appendUserAgent: `MingleApp/${version} (ios)`,
    includePlugins: ['@capacitor/keyboard'],
  },
  plugins: {
    // iPhone: SwiftUI already makes the page shorter (`App.swift`) and would undo the plugin's own resize.
    Keyboard: { resize: KeyboardResize.None },
    // The product is light by default, so the system bars need dark text whatever the device setting.
    SystemBars: { style: 'LIGHT' },
  },
}

export default config
