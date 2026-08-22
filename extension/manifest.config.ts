import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  // Deliberately does not contain "LinkedIn". LinkedIn's brand guidelines prohibit using
  // their mark in a third-party product *name* — descriptive use in the description, below,
  // is what they do allow — and Chrome Web Store policy prohibits using a third party's
  // trademark in a way that implies affiliation. Extensions have been removed over exactly
  // this. See STORE.md §2.
  name: 'SavedPlus — Saved Posts Search & Tags',
  description:
    'Search, tag, and mark-read your saved posts on LinkedIn. Indexed locally; nothing leaves your browser.',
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
      // Navigating to saved-posts from inside the app doesn't re-render the page: LinkedIn
      // hides the current route and loads the real, legacy saved-posts document into a
      // full-viewport same-origin iframe (/preload/?_bprMode=vanilla). With all_frames
      // false we were never injected there, so the shell mounted into the hidden husk of
      // the top document and the user saw LinkedIn's own list until they reloaded.
      // The cost is bounded: `matches` keeps this to www.linkedin.com frames, about:blank
      // frames are excluded (no match_about_blank), and the router chunk bails in a few
      // hundred bytes of work when the frame isn't the one that owns the shell.
      all_frames: true,
    },
  ],
  web_accessible_resources: [
    {
      resources: ['icons/*.png', 'assets/*'],
      matches: ['https://www.linkedin.com/*'],
    },
  ],
})
