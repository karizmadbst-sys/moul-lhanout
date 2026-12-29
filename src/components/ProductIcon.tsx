interface ProductIconProps {
  id: string;
  size?: number;
  className?: string;
}

/**
 * Unmistakable Moroccan grocery SVG icons used for icon-only order cards
 * and compact carried-item badges across every phone resolution.
 */
export function ProductIcon({ id, size = 38, className }: ProductIconProps) {
  const s = { width: size, height: size };

  switch (id) {
    case 'atay':
      // Classic green & gold Moroccan tea box (Sultan / Atay style)
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <rect x="9" y="7" width="30" height="34" rx="4" fill="#17663b" stroke="#0d3d23" strokeWidth="2.2" />
          <rect x="12" y="10" width="24" height="28" rx="2.5" fill="none" stroke="#e8c35a" strokeWidth="1.8" />
          <path d="M16 10h16v6H16z" fill="#e8c35a" opacity="0.22" />
          {/* Little Moroccan teapot & mint emblem */}
          <ellipse cx="24" cy="27" rx="7" ry="5.5" fill="#e8c35a" />
          <path d="M24 19c2 0 3 1.4 3 2.5h-6c0-1.1 1-2.5 3-2.5z" fill="#e8c35a" />
          <path d="M17 26c-2.5-0.8-3.6-2.8-3.2-4.6 1.5 1.1 2.4 2.1 3.7 2.8" fill="none" stroke="#e8c35a" strokeWidth="2" strokeLinecap="round" />
          <path d="M31 24.5c2.3 0 3.2 1.8 2.4 3.4-.5 1-1.6 1.4-2.8 1.2" fill="none" stroke="#e8c35a" strokeWidth="1.8" strokeLinecap="round" />
          {/* Mint sprig accent */}
          <path d="M20 15.5c2-2.2 5.2-2.2 8 0-2.6 1.6-5.4 1.6-8 0z" fill="#5ce089" />
          <circle cx="24" cy="18.2" r="1" fill="#e8c35a" />
        </svg>
      );

    case 'khobz':
      // Round golden Moroccan khobz flatbread with diagonal score marks
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <ellipse cx="24" cy="27" rx="18" ry="13" fill="#b37432" stroke="#6b4014" strokeWidth="2" />
          <ellipse cx="24" cy="24" rx="18" ry="12.5" fill="#e2a856" stroke="#85511b" strokeWidth="2" />
          <ellipse cx="24" cy="22.5" rx="13.5" ry="8.8" fill="#f0c783" />
          <path d="M16 19.5l5 5.5M23 17.5l5 6M29.5 19.5l4 4.5" stroke="#a66928" strokeWidth="2" strokeLinecap="round" />
          <circle cx="19" cy="26.5" r="1.2" fill="#c7883a" />
          <circle cx="27" cy="27" r="1.2" fill="#c7883a" />
          <circle cx="23" cy="24.5" r="1" fill="#f9e3ba" />
        </svg>
      );

    case 'danone':
      // Classic blue & white yogurt cup with foil lid
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M11 16h26l-3.4 23a3.5 3.5 0 0 1-3.5 3H17.9a3.5 3.5 0 0 1-3.5-3L11 16z" fill="#f5f9ff" stroke="#184f96" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M12.3 24h23.4l-1.8 12.2H14.1L12.3 24z" fill="#2876cf" />
          <ellipse cx="24" cy="15.5" rx="14.5" ry="4.5" fill="#3287e6" stroke="#184f96" strokeWidth="2" />
          <ellipse cx="24" cy="14.8" rx="11.5" ry="2.6" fill="#dcebff" />
          <circle cx="24" cy="30" r="3.4" fill="#fff" />
          <path d="M22.2 28.5c1.1-1.3 2.5-1.3 3.6 0-1.1 1.6-2.5 1.6-3.6 0z" fill="#f05a4f" />
          <path d="M38.5 14.8l3.5-1.6" stroke="#3287e6" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'zit':
      // Golden Moroccan cooking oil bottle with red cap
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <rect x="20" y="5" width="8" height="5.5" rx="1.8" fill="#d12c2c" stroke="#7a1515" strokeWidth="1.6" />
          <path d="M21 10.5h6l1 5.5 6.2 6.8a5 5 0 0 1 1.3 3.4V38a4.5 4.5 0 0 1-4.5 4.5H17A4.5 4.5 0 0 1 12.5 38V26.2a5 5 0 0 1 1.3-3.4L20 16l1-5.5z" fill="#f2bd2e" stroke="#8f6308" strokeWidth="2.1" strokeLinejoin="round" />
          <rect x="14.5" y="25" width="19" height="12" rx="2.5" fill="#fff6d6" stroke="#c98912" strokeWidth="1.4" />
          <ellipse cx="24" cy="31" rx="3.4" ry="4.4" fill="#f2a01d" />
          <path d="M24 27.2c1.2 1.8 2 2.9 2 4.1a2 2 0 1 1-4 0c0-1.2.8-2.3 2-4.1z" fill="#d12c2c" />
          <path d="M16.5 19.5c-1.1 1.2-1.7 2.5-1.9 3.6" stroke="#fff3c4" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'hlib':
      // Crisp blue & white milk carton with splash drop
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M14 16l4-8h12l4 8v25a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 14 41V16z" fill="#f7fbff" stroke="#185a9e" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M14 16h20l-4-8H18l-4 8z" fill="#2b79c9" stroke="#185a9e" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="14" y="27" width="20" height="14.5" fill="#2b79c9" />
          <path d="M24 20c2.2 2.7 3.6 4.4 3.6 6.2a3.6 3.6 0 1 1-7.2 0c0-1.8 1.4-3.5 3.6-6.2z" fill="#eaf4ff" stroke="#185a9e" strokeWidth="1.6" />
          <rect x="18" y="34" width="12" height="3.2" rx="1.6" fill="#ffffff" opacity="0.9" />
          <rect x="26" y="7" width="4.5" height="3" rx="1" fill="#ffffff" stroke="#185a9e" strokeWidth="1.3" />
        </svg>
      );

    case 'sokkar':
      // Iconic Moroccan conical blue sugar loaf (قالب السكر)
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M24 5.5c2 0 3.2 1.2 4 3.8l7.8 26.8c.9 3.1-1.3 6.4-4.6 6.4H16.8c-3.3 0-5.5-3.3-4.6-6.4L20 9.3c.8-2.6 2-3.8 4-3.8z" fill="#1e5fa8" stroke="#0d325e" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M17.5 19h13l3 10.5H14.5l3-10.5z" fill="#e8f3ff" stroke="#14457d" strokeWidth="1.4" />
          <rect x="20.2" y="21.6" width="7.6" height="5.4" rx="1" fill="#ffffff" stroke="#1e5fa8" strokeWidth="1.2" />
          <path d="M22.2 24.3h3.6M24 22.5v3.6" stroke="#c92a2a" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M22 10.5l-4.5 16" stroke="#6aaef2" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
          <ellipse cx="24" cy="39.5" rx="9" ry="1.8" fill="#123f75" opacity="0.55" />
        </svg>
      );

    case 'bimo':
      // Orange & gold Moroccan biscuit pack with cookie icon
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M6 15l3 2-3 2.5 3 2.5-3 2.5 3 2.5-3 2 3 2h30l3-2-3-2 3-2.5-3-2.5 3-2.5-3-2.5 3-2-3-2H9l-3 2z" fill="#df5e20" stroke="#7d2c08" strokeWidth="2" strokeLinejoin="round" />
          <rect x="11" y="16" width="26" height="16" rx="2.5" fill="#f7be4b" stroke="#9e4512" strokeWidth="1.4" />
          <circle cx="24" cy="24" r="6.2" fill="#b86b28" stroke="#6e380c" strokeWidth="1.6" />
          <circle cx="21.8" cy="22.2" r="1.2" fill="#4f2406" />
          <circle cx="26.2" cy="22.6" r="1.1" fill="#4f2406" />
          <circle cx="23.8" cy="26.2" r="1.2" fill="#4f2406" />
          <path d="M12.5 19h23" stroke="#fff3c7" strokeWidth="1.4" opacity="0.65" />
        </svg>
      );

    case 'bid':
      // Carton tray holding 3 crisp cream eggs
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <ellipse cx="14.5" cy="22" rx="6.2" ry="8.4" fill="#f8ebd5" stroke="#8f6741" strokeWidth="1.9" />
          <ellipse cx="33.5" cy="22" rx="6.2" ry="8.4" fill="#f2dfc1" stroke="#8f6741" strokeWidth="1.9" />
          <ellipse cx="24" cy="19.5" rx="6.8" ry="9.2" fill="#fff5e4" stroke="#8f6741" strokeWidth="2" />
          <path d="M6 27h36l-3.2 12a3.5 3.5 0 0 1-3.4 2.5H12.6A3.5 3.5 0 0 1 9.2 39L6 27z" fill="#c79e72" stroke="#6e4b2a" strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M10.5 31.5c2.2 2.5 5 2.5 7.2 0 2.2 2.5 10.4 2.5 12.6 0 2.2 2.5 5 2.5 7.2 0" fill="none" stroke="#875d34" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="21.8" cy="15.8" rx="1.6" ry="2.6" fill="#ffffff" opacity="0.85" />
        </svg>
      );

    case 'qahwa':
      // Rich roasted brown & gold Moroccan coffee pack with steaming cup
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M12 10h24l-1.5 30a3 3 0 0 1-3 2.8h-15a3 3 0 0 1-3-2.8L12 10z" fill="#4f2d1c" stroke="#29140a" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M11 7h26l-1 4.5H12L11 7z" fill="#d9ad48" stroke="#6b4b0e" strokeWidth="1.6" />
          <rect x="14.5" y="18" width="19" height="17" rx="3" fill="#e6be5c" />
          <path d="M19 25h9v3.8a4.5 4.5 0 0 1-9 0V25z" fill="#4f2d1c" />
          <path d="M28 25.8h1.5a2 2 0 0 1 0 3.6H28" fill="none" stroke="#4f2d1c" strokeWidth="1.7" />
          <path d="M21 21.5c-.6 1 .6 1.5 0 2.5M25 21.2c-.6 1 .6 1.5 0 2.5" fill="none" stroke="#7a4326" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'ma':
      // Clear refreshing mineral water bottle with bright blue cap & wave label
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <rect x="20" y="5" width="8" height="4.8" rx="1.6" fill="#1864ab" stroke="#0d3a66" strokeWidth="1.6" />
          <path d="M20.5 9.8h7l1.2 4.5 4.6 5.2a4.5 4.5 0 0 1 1.2 3.1V38a4.5 4.5 0 0 1-4.5 4.5h-12A4.5 4.5 0 0 1 13.5 38V22.6a4.5 4.5 0 0 1 1.2-3.1l4.6-5.2 1.2-4.5z" fill="#a5e3fa" stroke="#1864ab" strokeWidth="2.1" strokeLinejoin="round" />
          <rect x="14.5" y="24" width="19" height="9.5" fill="#228be6" />
          <path d="M14.5 28.5c3-2 6 2 9.5 0s6.5-2 9.5 0" fill="none" stroke="#e7f5ff" strokeWidth="2" strokeLinecap="round" />
          <path d="M17.5 18.8l-.8 3.2M17.5 35.8v3.2" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
        </svg>
      );

    case 'teffah':
      // Glossy red Moroccan apple with fresh green leaf
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M24 12c0-4 2-6.5 4.2-7.5" stroke="#5e3a1a" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <path d="M24.5 11.2c3.8-4 8.5-4.2 10.6-1-3 3.2-7.2 3.8-10.6 1z" fill="#4aa346" stroke="#265e24" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M24 13.5c-4.5-3.2-13.5-2.6-15 6.8C7.6 29.4 13.5 42 19.6 42c2 0 3.2-1.2 4.4-1.2s2.4 1.2 4.4 1.2c6.1 0 12-12.6 10.6-21.7-1.5-9.4-10.5-10-15-6.8z" fill="#d93232" stroke="#7d1515" strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M14.5 19.5c-1.5 2.5-1.9 5.5-1.4 8.2" stroke="#ff9e9e" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
          <circle cx="15.8" cy="17" r="1.3" fill="#ffd2d2" opacity="0.9" />
        </svg>
      );

    case 'banane':
      // Bunch of curved golden Moroccan bananas
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M18 11l3-5 4 1.5-2 5.5" fill="#734f1c" stroke="#472f0d" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M21 12.5c-8 7.5-10 21-2.5 29 1.5 1.5 4 0.5 3.6-1.8-1.4-7.5 1.6-17.2 7.4-24.2z" fill="#d9a51e" stroke="#785609" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M23.5 13c1.5 10.5-1.5 22-10 28-2.2 1.5-1 3.8 1.4 3.5 11.2-1.6 19.2-12.2 17.8-28.5z" fill="#f7ce3b" stroke="#855e08" strokeWidth="2" strokeLinejoin="round" />
          <path d="M24 12.5c7.5 5 13.8 16.5 13.5 28 0 1.8 2.4 2.2 3.2.5 4.2-9.5-0.2-24-11.5-30.5z" fill="#f0bf26" stroke="#785609" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M28 19.5c1.5 5 1.3 11.2-.8 16.2" stroke="#fff3a8" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <circle cx="13.5" cy="42.5" r="1.4" fill="#593a10" />
          <circle cx="38.5" cy="41.2" r="1.4" fill="#593a10" />
        </svg>
      );

    case 'limoun':
      // Fresh bright Moroccan orange with leaf & citrus sheen
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M24 10c0-2.5 1.4-4.2 3-5" stroke="#4f3314" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <path d="M24.2 9.5c3.5-4.5 9-5.2 12-1.5-3.4 4-8.2 4.6-12 1.5z" fill="#3a8c3c" stroke="#1f5420" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="24" cy="27" r="15.5" fill="#f27f18" stroke="#994205" strokeWidth="2.2" />
          <circle cx="24" cy="27" r="12.5" fill="#fa962a" opacity="0.45" />
          <circle cx="17.5" cy="20.5" r="1.2" fill="#ffd9a8" />
          <circle cx="20.5" cy="17.8" r="1" fill="#ffd9a8" />
          <circle cx="15" cy="25" r="1" fill="#ffd9a8" />
          <circle cx="30" cy="33" r="1" fill="#c75908" opacity="0.7" />
          <circle cx="27" cy="36" r="1" fill="#c75908" opacity="0.7" />
          <circle cx="32.5" cy="27" r="1" fill="#c75908" opacity="0.7" />
          <circle cx="24" cy="13.2" r="1.8" fill="#5e3e12" />
        </svg>
      );

    case 'inab':
      // Rich purple Moroccan grape cluster with green vine leaf
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <path d="M24 10c0-3 1.8-5.2 4.2-6" stroke="#5e3a1a" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <path d="M24 10.5c-4-4.2-9.2-4-11.2-.5 2.5 3.6 7.4 3.9 11.2.5z" fill="#5ca843" stroke="#2d611c" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M24 10.5c3.8-4 9-3.8 11 .4-2.5 3.2-7.2 3.4-11-.4z" fill="#6cc24e" stroke="#2d611c" strokeWidth="1.4" strokeLinejoin="round" />
          <circle cx="17" cy="19" r="5" fill="#7c3aa3" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="24" cy="18.5" r="5.2" fill="#8b45b3" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="31" cy="19" r="5" fill="#6e3091" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="19.5" cy="26.5" r="5.2" fill="#833dab" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="28.5" cy="26.5" r="5.2" fill="#692d8c" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="21.5" cy="34" r="4.8" fill="#78369e" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="26.8" cy="34" r="4.8" fill="#612882" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="24" cy="40.5" r="4.5" fill="#743499" stroke="#3f1759" strokeWidth="1.7" />
          <circle cx="22.4" cy="16.8" r="1.4" fill="#e2b8ff" opacity="0.85" />
          <circle cx="17.8" cy="24.8" r="1.3" fill="#e2b8ff" opacity="0.85" />
          <circle cx="20" cy="32.5" r="1.2" fill="#e2b8ff" opacity="0.8" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 48 48" style={s} className={className} aria-hidden="true">
          <rect x="10" y="10" width="28" height="28" rx="6" fill="#d4a644" stroke="#6b4b0e" strokeWidth="2" />
          <circle cx="24" cy="24" r="6" fill="#fff6d6" />
        </svg>
      );
  }
}

/** Crisp bill/coin payment cue for the icon-only order card when customer is paying. */
export function PaymentIcon({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 40 28" width={size} height={Math.round(size * 0.7)} className={className} aria-hidden="true">
      <rect x="2" y="3" width="36" height="22" rx="4" fill="#2c7c4c" stroke="#dce0ab" strokeWidth="2" />
      <rect x="6" y="7" width="28" height="14" rx="2" fill="none" stroke="#dce0ab" strokeWidth="1.2" opacity="0.7" />
      <circle cx="20" cy="14" r="4.5" fill="#e8c35a" />
      <circle cx="10" cy="14" r="1.4" fill="#dce0ab" />
      <circle cx="30" cy="14" r="1.4" fill="#dce0ab" />
    </svg>
  );
}

/** Classic Moroccan market scale icon for prompt/HUD badges. */
export function ScaleIcon({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={className} aria-hidden="true">
      <rect x="7" y="29" width="26" height="6" rx="2.5" fill="#17663b" stroke="#0d3d23" strokeWidth="1.8" />
      <rect x="11" y="16" width="18" height="14" rx="3" fill="#e8c35a" stroke="#7d5c10" strokeWidth="1.8" />
      <circle cx="20" cy="23" r="5" fill="#fffaf0" stroke="#7d5c10" strokeWidth="1.4" />
      <path d="M20 23l2.6-2.8" stroke="#c92a2a" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="18" y="11" width="4" height="5" fill="#9ea8a3" />
      <path d="M8 10h24l-2.5 3.5h-19L8 10z" fill="#cfd6d2" stroke="#4f5753" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
