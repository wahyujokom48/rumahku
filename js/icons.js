const SVG_BASE = 'fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"';

export function getIcon(name, size = 20) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24"`;
  switch (name) {
    case 'logo':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M4 15L16 5L28 15" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter"/>
        <path d="M9 14V27H23V17.5L18.5 13H9Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"/>
        <path d="M18.5 13V17.5H23" stroke="currentColor" stroke-width="2"/>
        <line x1="12.5" y1="20.5" x2="19.5" y2="20.5" stroke="currentColor" stroke-width="2"/>
      </svg>`;
    case 'desk':
      return `<svg ${s} ${SVG_BASE}><rect x="3" y="6" width="18" height="4"/><path d="M5 10v9M19 10v9M13 10v5h6"/></svg>`;
    case 'safe':
      return `<svg ${s} ${SVG_BASE}><rect x="4" y="4" width="16" height="16"/><circle cx="12" cy="12" r="3"/><path d="M7 20v1M17 20v1M12 9V7.5M12 16.5V15M9 12H7.5M16.5 12H15"/></svg>`;
    case 'property':
      return `<svg ${s} ${SVG_BASE}><path d="M3 11L12 4l9 7v9H3v-9Z"/><path d="M9.5 20v-6h5v6"/></svg>`;
    case 'medical':
      return `<svg ${s} ${SVG_BASE}><rect x="3" y="7" width="18" height="13"/><path d="M8 7V4h8v3M12 10.5v6M9 13.5h6"/></svg>`;
    case 'shelf':
      return `<svg ${s} ${SVG_BASE}><rect x="4" y="3" width="16" height="18"/><path d="M4 9.5h16M4 15.5h16M8 6v3.5M11.5 5v4.5M15 11.5v4"/></svg>`;
    case 'custom':
      return `<svg ${s} ${SVG_BASE}><path d="M3 6h7l2 2h9v11H3V6Z"/></svg>`;
    case 'home':
      return `<svg ${s} ${SVG_BASE}><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1v-9.5Z"/></svg>`;
    case 'calendar':
      return `<svg ${s} ${SVG_BASE}><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4M8 14h3v3H8z"/></svg>`;
    case 'settings':
      return `<svg ${s} ${SVG_BASE}><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>`;
    case 'search':
      return `<svg ${s} ${SVG_BASE}><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>`;
    case 'plus':
      return `<svg ${s} ${SVG_BASE}><path d="M12 4v16M4 12h16"/></svg>`;
    case 'lock':
      return `<svg ${s} ${SVG_BASE}><rect x="5" y="10" width="14" height="11"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`;
    case 'unlock':
      return `<svg ${s} ${SVG_BASE}><rect x="5" y="10" width="14" height="11"/><path d="M8 10V7a4 4 0 0 1 7.6-1.7"/></svg>`;
    case 'sun':
      return `<svg ${s} ${SVG_BASE}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>`;
    case 'moon':
      return `<svg ${s} ${SVG_BASE}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>`;
    case 'cloud':
      return `<svg ${s} ${SVG_BASE}><path d="M6.5 18h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 8.7 4.2 4.2 0 0 0 6.5 18Z"/></svg>`;
    case 'link':
      return `<svg ${s} ${SVG_BASE}><path d="M10 14l4-4M8.5 11.5l-2.5 2.5a3.5 3.5 0 0 0 5 5l2.5-2.5M15.5 12.5l2.5-2.5a3.5 3.5 0 0 0-5-5L10.5 7.5"/></svg>`;
    case 'upload':
      return `<svg ${s} ${SVG_BASE}><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>`;
    case 'download':
      return `<svg ${s} ${SVG_BASE}><path d="M12 4v12M7 11l5 5 5-5M4 20h16"/></svg>`;
    case 'eye':
      return `<svg ${s} ${SVG_BASE}><path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>`;
    case 'eyeOff':
      return `<svg ${s} ${SVG_BASE}><path d="M3 3l18 18M10.6 6.2A10.6 10.6 0 0 1 12 6c6.2 0 10 6 10 6a16.8 16.8 0 0 1-3.2 3.8M6.5 8.5A16.8 16.8 0 0 0 2 12s3.8 6 10 6c1.4 0 2.7-.3 3.9-.8"/></svg>`;
    case 'copy':
      return `<svg ${s} ${SVG_BASE}><rect x="9" y="9" width="11" height="11"/><path d="M5 15H4V4h11v1"/></svg>`;
    case 'check':
      return `<svg ${s} ${SVG_BASE}><path d="M4 12.5l5 5 11-11"/></svg>`;
    case 'alert':
      return `<svg ${s} ${SVG_BASE}><path d="M12 3L2.5 20h19L12 3Z"/><path d="M12 10v4M12 17.2v.3"/></svg>`;
    case 'close':
      return `<svg ${s} ${SVG_BASE}><path d="M5 5l14 14M19 5L5 19"/></svg>`;
    case 'menu':
      return `<svg ${s} ${SVG_BASE}><path d="M3 6h18M3 12h18M3 18h18"/></svg>`;
    case 'trash':
      return `<svg ${s} ${SVG_BASE}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`;
    case 'edit':
      return `<svg ${s} ${SVG_BASE}><path d="M4 20h4l11-11-4-4L4 16v4Z"/></svg>`;
    case 'pin':
      return `<svg ${s} ${SVG_BASE}><path d="M15 4l5 5-4 4v4l-2 2-4-4-5 5M7 13l4-4 4-5"/></svg>`;
    case 'external':
      return `<svg ${s} ${SVG_BASE}><path d="M14 4h6v6M20 4L10 14M18 13v7H4V6h7"/></svg>`;
    case 'wallet':
      return `<svg ${s} ${SVG_BASE}><rect x="3" y="6" width="18" height="13"/><path d="M3 10h18M15 14h4"/></svg>`;
    case 'compass':
      return `<svg ${s} ${SVG_BASE}><circle cx="12" cy="12" r="9"/><polygon points="15 9 10 10 9 15 14 14 15 9"/></svg>`;
    case 'target':
      return `<svg ${s} ${SVG_BASE}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>`;
    case 'heart':
      return `<svg ${s} ${SVG_BASE}><path d="M12 20s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 3C19.5 15.3 12 20 12 20Z"/></svg>`;
    case 'note':
      return `<svg ${s} ${SVG_BASE}><path d="M5 4h14v11l-5 5H5V4Z"/><path d="M14 20v-5h5M8 9h8M8 13h5"/></svg>`;
    case 'users':
      return `<svg ${s} ${SVG_BASE}><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.3"/><path d="M16.5 14.3c2.5.4 4.5 2.1 4.5 4.7"/></svg>`;
    case 'checklist':
      return `<svg ${s} ${SVG_BASE}><path d="M4 7l2 2 3-3M4 13l2 2 3-3M4 19l2 2 3-3M12 7h8M12 13h8M12 19h8"/></svg>`;
    case 'shield':
      return `<svg ${s} ${SVG_BASE}><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z"/><path d="M9.5 12l2 2 3.5-3.5"/></svg>`;
    case 'camera':
      return `<svg ${s} ${SVG_BASE}><path d="M4 8h3l2-3h6l2 3h3v11H4V8Z"/><circle cx="12" cy="13.5" r="3"/></svg>`;
    case 'print':
      return `<svg ${s} ${SVG_BASE}><path d="M7 8V4h10v4M6 17H4v-6h16v6h-2"/><rect x="7" y="14" width="10" height="6"/></svg>`;
    case 'history':
      return `<svg ${s} ${SVG_BASE}><path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4.5l3 2"/></svg>`;
    case 'workout':
      return `<svg ${s} ${SVG_BASE}><path d="M3 10v4M6 8v8M18 8v8M21 10v4M6 12h12"/></svg>`;
    case 'file':
    default:
      return `<svg ${s} ${SVG_BASE}><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 12h6M9 16h4"/></svg>`;
  }
}
