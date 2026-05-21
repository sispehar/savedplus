import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  name: 'SavedPlus — LinkedIn Saved Posts',
  description:
    'Search, tag, and mark-read your LinkedIn saved posts. Indexed locally; nothing leaves your browser.',
  version: pkg.version || '0.1.0',
  minimum_chrome_version: '114',
  icons: {
    16: 'icons/16.png',
    32: 'icons/32.png',
    48: 'icons/48.png',
    128: 'icons/128.png',
  },
  action: {
    default_title: 'SavedPlus',
    default_popup: 'src/popup/index.html',
    default_icon: {
      16: 'icons/16.png',
      32: 'icons/32.png',
      48: 'icons/48.png',
      128: 'icons/128.png',
    },
  },
  permissions: ['storage'],
  host_permissions: ['https://www.linkedin.com/*'],
  content_scripts: [
    {
      matches: ['https://www.linkedin.com/*'],
      js: ['src/content/index.tsx'],
      // document_end runs as soon as DOM is parsed, ~2s earlier than document_idle on
      // LinkedIn. The saved-posts layout is server-rendered, so findLayout() succeeds
      // immediately at this point and we don't need to wait for window.onload + idle.
      run_at: 'document_end',
      all_frames: false,
    },
  ],
  web_accessible_resources: [
    {
      resources: ['icons/*.png', 'assets/*'],
      matches: ['https://www.linkedin.com/*'],
    },
  ],
})
