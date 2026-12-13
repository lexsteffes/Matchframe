// Schlichte Strich-Icons (24×24), Farbe über currentColor.
const paths: Record<string, string> = {
  projects: 'M3 7h18M3 12h18M3 17h12',
  analyse: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  boards: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  scenes: 'M3 5h18v14H3zM3 9h18M8 5v4M16 5v4',
  editor: 'M4 20l4-1 11-11-3-3L5 16z',
  export: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  squad: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M17 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  cursor: 'M6 3l12 9-5.5 1.2L15 19l-2.5 1.2-2.6-5.8L6 18z',
  arrowTool: 'M5 19L18 6M18 6h-8M18 6v8',
  lineTool: 'M5 17l5-8 5 5 4-8',
  area: 'M4 9l7-5 9 6-3 10H7z',
  spot: 'M12 4v9M5 17a7 2.6 0 1 0 14 0a7 2.6 0 1 0-14 0',
  path: 'M4 19l4-7 5 3 4-8M17 7l-3.6.6M17 7l.6 3.6',
  cloud: 'M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z',
  cloudOff: 'M7 18h10m2.6-1.4A4 4 0 0 0 17.6 10 6 6 0 0 0 9 6.6M6.1 9.5A4.25 4.25 0 0 0 7 18M3 3l18 18',
  cloudUp: 'M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18zM12 15V10M9.5 12.5 12 10l2.5 2.5',
  ring: 'M3 15a9 3.6 0 1 0 18 0a9 3.6 0 1 0-18 0M12 5.5a2 2 0 1 0 0 .01M12 8.5v4',
  text: 'M5 6h14M12 6v13M9 19h6',
  free: 'M3 17c3-6 5-9 7-6s1 7 4 6 4-8 7-9',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12h-3',
  focus: 'M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3',
  sidebar: 'M3 4h18v16H3zM9 4v16',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  back: 'M15 18l-6-6 6-6',
  video: 'M3 6h13v12H3zM16 10l5-3v10l-5-3',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  check: 'M5 12l5 5 9-10',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  rewind: 'M11 6l-7 6 7 6zM20 6l-7 6 7 6z',
  forward: 'M13 6l7 6-7 6zM4 6l7 6-7 6z',
  stepBack: 'M18 6l-8 6 8 6zM6 6v12',
  stepFwd: 'M6 6l8 6-8 6zM18 6v12',
  volume: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6',
  mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  dropbox: 'M7 3l5 3.2L7 9.4 2 6.2zM17 3l5 3.2-5 3.2-5-3.2zM2 12.6l5-3.2 5 3.2-5 3.2zM17 9.4l5 3.2-5 3.2-5-3.2zM7 17l5-3.2 5 3.2-5 3.2z',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  calendar: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
}

const filled = new Set(['play', 'pause', 'rewind', 'forward', 'stepBack', 'stepFwd'])

export function Icon({ name, size = 18, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  const d = paths[name] ?? ''
  const fill = filled.has(name)
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke={fill ? 'none' : 'currentColor'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="5" width="24" height="18" rx="4" fill="none" stroke="var(--accent)" strokeWidth="2.2" />
      <path d="M11 10l7 4-7 4z" fill="var(--accent)" />
    </svg>
  )
}
