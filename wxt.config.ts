// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-svelte', '@wxt-dev/i18n/module'],
  manifestVersion: 3,
  // The sources zip for addons.mozilla.org's review: only what's needed to rebuild.
  zip: { excludeSources: ['CLAUDE.md', 'run.sh', 'start-claude.sh'] },
  manifest: ({ browser }) => ({
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    host_permissions: ['http://*/*', 'https://*/*'],
    permissions: ['storage', 'tabs', 'webNavigation', 'alarms', 'idle', 'notifications'],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'lares-browser@irgendwer008.github.io',
          // Firefox's built-in data consent (and `data_collection_permissions`) needs 140.
          strict_min_version: '140.0',
          // Nothing goes to the developers. Guardian notifications send technical data (browser /
          // OS name, what happened to Lares) to services the user sets up – optional: nothing is
          // sent without the user's consent, everything else works without it.
          data_collection_permissions: { required: ['none'], optional: ['technicalAndInteraction'] },
        },
      },
    }),
  }),
});
