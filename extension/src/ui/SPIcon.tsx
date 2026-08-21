import type { SVGProps } from 'react'

export type SPIconName =
  | 'search' | 'x' | 'tag' | 'check' | 'check-circle' | 'circle' | 'dot-3'
  | 'plus' | 'minus' | 'globe' | 'image' | 'link' | 'bookmark' | 'bookmark-filled'
  | 'eye' | 'eye-off' | 'filter' | 'home' | 'users' | 'briefcase' | 'chat'
  | 'bell' | 'sparkles' | 'chevron-down' | 'chevron-right' | 'command' | 'trash'
  | 'settings' | 'note' | 'square' | 'check-square' | 'pencil' | 'merge' | 'grip'
  | 'copy' | 'alert' | 'download' | 'bookmark-x' | 'arrow-up' | 'arrow-down'
  | 'arrow-right' | 'refresh'

type Props = Omit<SVGProps<SVGSVGElement>, 'stroke'> & {
  name: SPIconName
  size?: number
  stroke?: number
}

export function SPIcon({ name, size = 16, stroke = 1.75, ...rest }: Props) {
  const props: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: stroke,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    ...rest,
  }
  switch (name) {
    case 'settings':
      return (<svg {...props}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2.2" /><circle cx="8" cy="17" r="2.2" /></svg>)
    case 'note':
      return (<svg {...props}><path d="M5 4.5h14v10l-4.5 4.5H5z" /><path d="M19 14.5h-4.5V19" /><path d="M8.5 9h7M8.5 12.5h4" /></svg>)
    case 'search':
      return (<svg {...props}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" /></svg>)
    case 'x':
      return (<svg {...props}><path d="M6 6l12 12M18 6L6 18" /></svg>)
    case 'tag':
      return (<svg {...props}><path d="M3.5 12.5V4.5h8l9 9-8 8-9-9z" /><circle cx="8" cy="8" r="1.5" /></svg>)
    case 'check':
      return (<svg {...props}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>)
    case 'check-circle':
      return (<svg {...props}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg>)
    case 'circle':
      return (<svg {...props}><circle cx="12" cy="12" r="8.5" /></svg>)
    case 'dot-3':
      return (<svg {...props}>
        <circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none" />
      </svg>)
    case 'plus':
      return (<svg {...props}><path d="M12 5v14M5 12h14" /></svg>)
    case 'minus':
      return (<svg {...props}><path d="M5 12h14" /></svg>)
    case 'globe':
      return (<svg {...props}>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c2.5 2.5 4 5.5 4 8.5s-1.5 6-4 8.5c-2.5-2.5-4-5.5-4-8.5s1.5-6 4-8.5z" />
      </svg>)
    case 'image':
      return (<svg {...props}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
        <circle cx="9" cy="10" r="1.5" />
        <path d="M4 18l5-5 4 4 3-3 4 4" />
      </svg>)
    case 'link':
      return (<svg {...props}>
        <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
        <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
      </svg>)
    case 'bookmark':
      return (<svg {...props}><path d="M6 4h12v17l-6-4-6 4z" /></svg>)
    case 'bookmark-filled':
      return (<svg {...props}><path d="M6 4h12v17l-6-4-6 4z" fill="currentColor" stroke="currentColor" /></svg>)
    case 'eye':
      return (<svg {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>)
    case 'eye-off':
      return (<svg {...props}>
        <path d="M3 3l18 18M10.5 6.3A10 10 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-3.4 4.1M6.6 6.6A17 17 0 002 12s3.5 6 10 6a10 10 0 003-.4" />
        <path d="M9.5 9.5a3 3 0 004.2 4.2" />
      </svg>)
    case 'filter':
      return (<svg {...props}><path d="M3.5 5.5h17l-7 8.5v6l-3-1.5v-4.5l-7-8.5z" /></svg>)
    case 'home':
      return (<svg {...props}><path d="M4 11l8-7 8 7v9.5h-5.5v-6h-5v6H4z" /></svg>)
    case 'users':
      return (<svg {...props}>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M3 19c.5-3 3-5 6-5s5.5 2 6 5" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M16.5 14c2.5.3 4 2 4.5 4.5" />
      </svg>)
    case 'briefcase':
      return (<svg {...props}>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2" />
        <path d="M3 13h18" />
      </svg>)
    case 'chat':
      return (<svg {...props}><path d="M4 5h16v11H8l-4 4z" /></svg>)
    case 'bell':
      return (<svg {...props}><path d="M5 16V11a7 7 0 0114 0v5l2 2H3z" /><path d="M10 21a2 2 0 004 0" /></svg>)
    case 'sparkles':
      return (<svg {...props}>
        <path d="M12 4l1.5 4.5L18 10l-4.5 1.5L12 16l-1.5-4.5L6 10l4.5-1.5z" />
        <path d="M19 16l.7 2L21.5 19l-1.8 1L19 22l-.7-2L16.5 19l1.8-1z" />
      </svg>)
    case 'chevron-down':
      return (<svg {...props}><path d="M6 9l6 6 6-6" /></svg>)
    case 'chevron-right':
      return (<svg {...props}><path d="M9 6l6 6-6 6" /></svg>)
    case 'command':
      return (<svg {...props}><path d="M9 3a3 3 0 010 6H6V6a3 3 0 013-3zM15 3a3 3 0 100 6h3V6a3 3 0 00-3-3zM9 21a3 3 0 010-6h3v3a3 3 0 01-3 3zM15 21a3 3 0 100-6h-3v3a3 3 0 003 3zM9 9h6v6H9z" /></svg>)
    case 'trash':
      return (<svg {...props}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>)
    case 'square':
      return (<svg {...props}><rect x="4.5" y="4.5" width="15" height="15" rx="3.5" /></svg>)
    case 'check-square':
      return (<svg {...props}>
        <rect x="4.5" y="4.5" width="15" height="15" rx="3.5" fill="currentColor" stroke="currentColor" />
        <path d="M8.5 12.3l2.6 2.6 4.7-5.4" stroke="var(--surface)" />
      </svg>)
    case 'pencil':
      return (<svg {...props}><path d="M4 20h4l10-10a2.5 2.5 0 00-3.5-3.5L4.5 16.5z" /><path d="M13.5 7.5l3 3" /></svg>)
    case 'merge':
      return (<svg {...props}><path d="M6 4v5a4 4 0 004 4h8" /><path d="M15 10l3 3-3 3" /><path d="M6 13v7" /></svg>)
    case 'grip':
      return (<svg {...props}>
        <circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none" />
      </svg>)
    case 'copy':
      return (<svg {...props}>
        <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
        <path d="M15.5 5.5H7A2.5 2.5 0 004.5 8v8" />
      </svg>)
    case 'alert':
      return (<svg {...props}><path d="M12 4.5l8.5 15H3.5z" /><path d="M12 10v4" /><path d="M12 17.2v.1" /></svg>)
    case 'download':
      return (<svg {...props}><path d="M12 4v11M7.5 11l4.5 4.5L16.5 11" /><path d="M4.5 19.5h15" /></svg>)
    case 'bookmark-x':
      return (<svg {...props}><path d="M6 4h9v17l-4.5-3.5L6 21z" /><path d="M15.5 5.5l5 5M20.5 5.5l-5 5" /></svg>)
    case 'arrow-up':
      return (<svg {...props}><path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" /></svg>)
    case 'arrow-down':
      return (<svg {...props}><path d="M12 5v13M6.5 12.5L12 18l5.5-5.5" /></svg>)
    case 'arrow-right':
      return (<svg {...props}><path d="M5 12h13M12.5 6.5L18 12l-5.5 5.5" /></svg>)
    case 'refresh':
      return (<svg {...props}>
        <path d="M20 11.5A8 8 0 1 1 12 4c2.3 0 4.4.9 6 2.4L20 8.5" />
        <path d="M20 4v4.5h-4.5" />
      </svg>)
    default:
      return null
  }
}
