import type { CapacitorConfig } from '@capacitor/cli'
import { KeyboardResize } from '@capacitor/keyboard'
import { server, version } from './shell.mjs'

const config: CapacitorConfig = {
  appId: 'app.mingle.dev',
  appName: '밍글',
  webDir: 'www',
  server: {
    // The app starts on the shared connection screen, which moves on to the server.
    // The server's own screens open here. Every other address goes to the default browser.
    // The host allows the move. Android also needs the origin when the address has a port.
    allowNavigation: [new URL(server).hostname, server],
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
