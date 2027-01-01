import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import { brand } from './lib/brand';

const logToken = process.env.ANYBOT_DEV_LOG_TOKEN ?? '';

export default defineConfig({
  hooks: {
    // The compiler for React and TypeScript. Safari cannot run code in pages, so it goes without.
    // And the parser that takes a site's bundled code apart.
    'build:publicAssets': (wxt, files) => { if (wxt.config.browser !== 'safari') files.push({ absoluteSrc: resolve('node_modules/esbuild-wasm/esbuild.wasm'), relativeDest: 'esbuild.wasm' }, { absoluteSrc: resolve('unpack/pkg/unpack.wasm'), relativeDest: 'unpack.wasm' }); },
  },
  manifestVersion: 3,
  vite: ({ command }) => ({
    define: { __ANYBOT_DEV_LOG_TOKEN__: JSON.stringify(command === 'serve' ? logToken : '') },
  }),
  manifest: ({ browser }) => ({
    name: brand,
    description: 'An AI agent on every website. It does tasks for you and reshapes sites, from inside your browser.',
    permissions: ['storage', 'unlimitedStorage', 'scripting', 'tabs', 'alarms', 'webNavigation',
      ...(browser === 'safari' ? [] : ['identity', 'downloads']), ...(browser === 'chrome' || browser === 'edge' ? ['debugger', 'userScripts'] : [])],
    ...(browser === 'firefox' && { optional_permissions: ['userScripts'] }),
    // Screenshots need exactly this pattern; http and https alone are refused.
    host_permissions: ['<all_urls>'],
    action: { default_title: brand },
    commands: { 'toggle-changes': { suggested_key: { default: 'Alt+Shift+O' }, description: 'Show the original site or your changed one' }, 'toggle-chat': { suggested_key: { default: 'Alt+Shift+A' }, description: 'Open or minimize the chat' } },
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    ...(browser === 'chrome' || browser === 'edge' ? { minimum_chrome_version: '120' } : {}),
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'any-bot@local.invalid',
          data_collection_permissions: { required: ['none'], optional: ['websiteContent', 'personalCommunications', 'authenticationInfo'] },
        },
      },
    }),
  }),
});
