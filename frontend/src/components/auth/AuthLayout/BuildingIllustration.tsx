/**
 * Original architectural line illustration for the auth brand panel:
 * a modern institutional building drawn in fine technical-drawing
 * lines, with subtle Electric Lime accents and a dashed energy-flow
 * path to a meter. Purely decorative — hidden from assistive tech.
 */
export function BuildingIllustration() {
  return (
    <svg
      className="auth-layout__illustration"
      viewBox="0 0 440 300"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g stroke="#E8ECE8" strokeWidth="1.2">
        {/* Ground line */}
        <line x1="20" y1="252" x2="420" y2="252" strokeOpacity="0.45" />
        <line x1="90" y1="252" x2="90" y2="259" strokeOpacity="0.3" strokeWidth="1" />
        <line x1="210" y1="252" x2="210" y2="259" strokeOpacity="0.3" strokeWidth="1" />
        <line x1="350" y1="252" x2="350" y2="259" strokeOpacity="0.3" strokeWidth="1" />

        {/* Left wing */}
        <rect x="48" y="158" width="84" height="94" strokeOpacity="0.55" />
        <rect x="62" y="178" width="18" height="14" strokeOpacity="0.5" />
        <rect x="94" y="178" width="18" height="14" strokeOpacity="0.5" />
        <rect x="62" y="204" width="18" height="14" strokeOpacity="0.5" />

        {/* Main tower: top face, side face, front facade */}
        <polygon points="132,64 282,64 330,92 180,92" strokeOpacity="0.55" />
        <polygon points="282,64 330,92 330,252 282,252" strokeOpacity="0.55" />
        <rect x="132" y="64" width="150" height="188" strokeOpacity="0.7" />

        {/* Side-face mullions and floor lines */}
        <line x1="298" y1="73" x2="298" y2="252" strokeOpacity="0.35" strokeWidth="1" />
        <line x1="314" y1="83" x2="314" y2="252" strokeOpacity="0.35" strokeWidth="1" />
        <line x1="282" y1="118" x2="330" y2="146" strokeOpacity="0.35" strokeWidth="1" />
        <line x1="282" y1="164" x2="330" y2="192" strokeOpacity="0.35" strokeWidth="1" />
        <line x1="282" y1="210" x2="330" y2="238" strokeOpacity="0.35" strokeWidth="1" />

        {/* Front-facade window grid */}
        <rect x="152" y="88" width="28" height="20" strokeOpacity="0.5" />
        <rect x="192" y="88" width="28" height="20" strokeOpacity="0.5" />
        <rect x="152" y="124" width="28" height="20" strokeOpacity="0.5" />
        <rect x="192" y="124" width="28" height="20" strokeOpacity="0.5" />
        <rect x="232" y="124" width="28" height="20" strokeOpacity="0.5" />
        <rect x="192" y="160" width="28" height="20" strokeOpacity="0.5" />
        <rect x="232" y="160" width="28" height="20" strokeOpacity="0.5" />
        <rect x="152" y="196" width="28" height="20" strokeOpacity="0.5" />
        <rect x="192" y="196" width="28" height="20" strokeOpacity="0.5" />
        <rect x="232" y="196" width="28" height="20" strokeOpacity="0.5" />

        {/* Entrance */}
        <rect x="192" y="216" width="28" height="36" strokeOpacity="0.65" />
        <line x1="206" y1="216" x2="206" y2="252" strokeOpacity="0.5" strokeWidth="1" />

        {/* Antenna */}
        <line x1="207" y1="64" x2="207" y2="36" strokeOpacity="0.6" />
        <line x1="199" y1="42" x2="215" y2="42" strokeOpacity="0.6" strokeWidth="1" />

        {/* Dimension line beside the side face */}
        <line
          x1="348"
          y1="92"
          x2="348"
          y2="252"
          strokeOpacity="0.3"
          strokeWidth="1"
          strokeDasharray="2 4"
        />
        <line x1="342" y1="92" x2="354" y2="92" strokeOpacity="0.3" strokeWidth="1" />
        <line x1="342" y1="252" x2="354" y2="252" strokeOpacity="0.3" strokeWidth="1" />
      </g>

      {/* Electric Lime accents */}
      <g stroke="#B7D957">
        <rect
          x="94"
          y="204"
          width="18"
          height="14"
          fill="#B7D957"
          fillOpacity="0.3"
          strokeOpacity="0.9"
        />
        <rect
          x="232"
          y="88"
          width="28"
          height="20"
          fill="#B7D957"
          fillOpacity="0.3"
          strokeOpacity="0.9"
        />
        <rect
          x="152"
          y="160"
          width="28"
          height="20"
          fill="#B7D957"
          fillOpacity="0.3"
          strokeOpacity="0.9"
        />

        {/* Energy-flow path from the building to the meter */}
        <path
          d="M330 252 H388 V226"
          strokeWidth="1.4"
          strokeOpacity="0.85"
          strokeDasharray="5 4"
        />
        <circle cx="330" cy="252" r="2.5" fill="none" strokeOpacity="0.9" />
        <rect x="380" y="226" width="16" height="26" strokeOpacity="0.7" />
        <line x1="384" y1="236" x2="392" y2="236" strokeOpacity="0.8" strokeWidth="1" />
      </g>

      <circle cx="207" cy="32" r="2.5" fill="#B7D957" fillOpacity="0.9" />
      <circle cx="388" cy="222" r="3" fill="#B7D957" fillOpacity="0.9" />
    </svg>
  );
}
