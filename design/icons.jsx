/* Small icon set — original geometric line icons, not branded */

const SPIcon = ({ name, size = 16, stroke = 1.75, ...rest }) => {
  const props = {
    width: size, height: size, viewBox: "0 0 24 24",
    fill: "none", stroke: "currentColor",
    strokeWidth: stroke, strokeLinecap: "round", strokeLinejoin: "round",
    ...rest,
  };
  switch (name) {
    case "search":
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M20 20l-4.3-4.3" />
        </svg>
      );
    case "x":
      return (
        <svg {...props}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );
    case "tag":
      return (
        <svg {...props}>
          <path d="M3.5 12.5V4.5h8l9 9-8 8-9-9z" />
          <circle cx="8" cy="8" r="1.5" />
        </svg>
      );
    case "check":
      return (
        <svg {...props}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      );
    case "check-circle":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5l3 3 5-6" />
        </svg>
      );
    case "circle":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" />
        </svg>
      );
    case "dot-3":
      return (
        <svg {...props}>
          <circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case "plus":
      return (
        <svg {...props}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "minus":
      return (
        <svg {...props}>
          <path d="M5 12h14" />
        </svg>
      );
    case "globe":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.5 2.5 4 5.5 4 8.5s-1.5 6-4 8.5c-2.5-2.5-4-5.5-4-8.5s1.5-6 4-8.5z" />
        </svg>
      );
    case "image":
      return (
        <svg {...props}>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <circle cx="9" cy="10" r="1.5" />
          <path d="M4 18l5-5 4 4 3-3 4 4" />
        </svg>
      );
    case "link":
      return (
        <svg {...props}>
          <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
        </svg>
      );
    case "bookmark":
      return (
        <svg {...props}>
          <path d="M6 4h12v17l-6-4-6 4z" />
        </svg>
      );
    case "bookmark-filled":
      return (
        <svg {...props}>
          <path d="M6 4h12v17l-6-4-6 4z" fill="currentColor" stroke="currentColor" />
        </svg>
      );
    case "eye":
      return (
        <svg {...props}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case "eye-off":
      return (
        <svg {...props}>
          <path d="M3 3l18 18M10.5 6.3A10 10 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-3.4 4.1M6.6 6.6A17 17 0 002 12s3.5 6 10 6a10 10 0 003-.4" />
          <path d="M9.5 9.5a3 3 0 004.2 4.2" />
        </svg>
      );
    case "filter":
      return (
        <svg {...props}>
          <path d="M3.5 5.5h17l-7 8.5v6l-3-1.5v-4.5l-7-8.5z" />
        </svg>
      );
    case "home":
      return (
        <svg {...props}>
          <path d="M4 11l8-7 8 7v9.5h-5.5v-6h-5v6H4z" />
        </svg>
      );
    case "users":
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 19c.5-3 3-5 6-5s5.5 2 6 5" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16.5 14c2.5.3 4 2 4.5 4.5" />
        </svg>
      );
    case "briefcase":
      return (
        <svg {...props}>
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2" />
          <path d="M3 13h18" />
        </svg>
      );
    case "chat":
      return (
        <svg {...props}>
          <path d="M4 5h16v11H8l-4 4z" />
        </svg>
      );
    case "bell":
      return (
        <svg {...props}>
          <path d="M5 16V11a7 7 0 0114 0v5l2 2H3z" />
          <path d="M10 21a2 2 0 004 0" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...props}>
          <path d="M12 4l1.5 4.5L18 10l-4.5 1.5L12 16l-1.5-4.5L6 10l4.5-1.5z" />
          <path d="M19 16l.7 2L21.5 19l-1.8 1L19 22l-.7-2L16.5 19l1.8-1z" />
        </svg>
      );
    case "chevron-down":
      return (
        <svg {...props}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      );
    case "chevron-right":
      return (
        <svg {...props}>
          <path d="M9 6l6 6-6 6" />
        </svg>
      );
    case "command":
      return (
        <svg {...props}>
          <path d="M9 3a3 3 0 010 6H6V6a3 3 0 013-3zM15 3a3 3 0 100 6h3V6a3 3 0 00-3-3zM9 21a3 3 0 010-6h3v3a3 3 0 01-3 3zM15 21a3 3 0 100-6h-3v3a3 3 0 003 3zM9 9h6v6H9z" />
        </svg>
      );
    case "trash":
      return (
        <svg {...props}>
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
        </svg>
      );
    default:
      return null;
  }
};

window.SPIcon = SPIcon;
