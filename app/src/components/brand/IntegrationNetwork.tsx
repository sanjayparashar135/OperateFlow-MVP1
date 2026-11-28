/**
 * Full-bleed abstract coordination network for the product landing page.
 * No technology labels; reduced-motion safe.
 */
export function IntegrationNetwork({ className = '' }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <svg
        className="h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id="of-wash-a" cx="20%" cy="25%" r="55%">
            <stop offset="0%" stopColor="#bfdbfe" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#bfdbfe" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="of-wash-b" cx="85%" cy="70%" r="50%">
            <stop offset="0%" stopColor="#99f6e4" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#99f6e4" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="of-wash-c" cx="55%" cy="45%" r="40%">
            <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#dbeafe" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="of-link-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.08" />
            <stop offset="50%" stopColor="#0f766e" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.1" />
          </linearGradient>
          <linearGradient id="of-link-b" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.22" />
          </linearGradient>
          <filter id="of-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect width="1440" height="900" fill="#f3f6fa" />
        <rect width="1440" height="900" fill="url(#of-wash-a)" />
        <rect width="1440" height="900" fill="url(#of-wash-b)" />
        <rect width="1440" height="900" fill="url(#of-wash-c)" />

        {/* Distant layer */}
        <g
          stroke="url(#of-link-b)"
          strokeWidth="1"
          opacity="0.45"
          className="of-network-lines-far"
        >
          <path d="M80 160 C220 80, 360 120, 520 200" />
          <path d="M520 200 C680 280, 820 240, 980 160" />
          <path d="M980 160 C1120 100, 1260 140, 1380 220" />
          <path d="M120 720 C280 640, 420 680, 580 760" />
          <path d="M580 760 C760 840, 920 800, 1100 700" />
          <path d="M200 420 C360 360, 520 400, 700 480" />
          <path d="M700 480 C860 560, 1040 520, 1240 440" />
          <path d="M160 280 C300 340, 420 300, 560 240" />
          <path d="M880 280 C1020 340, 1140 300, 1320 360" />
          <path d="M240 560 C380 500, 540 540, 720 620" />
          <path d="M720 620 C900 700, 1060 660, 1280 580" />
        </g>

        {/* Mid / foreground paths */}
        <g stroke="url(#of-link-a)" strokeWidth="1.6" className="of-network-lines">
          <path id="p1" d="M100 450 C280 280, 460 280, 640 450" />
          <path id="p2" d="M640 450 C820 620, 1000 620, 1180 450" />
          <path id="p3" d="M100 450 C280 620, 460 620, 640 450" />
          <path id="p4" d="M640 450 C820 280, 1000 280, 1180 450" />
          <path id="p5" d="M320 180 C420 300, 520 360, 640 450" />
          <path id="p6" d="M960 180 C860 300, 760 360, 640 450" />
          <path id="p7" d="M320 720 C420 600, 520 540, 640 450" />
          <path id="p8" d="M960 720 C860 600, 760 540, 640 450" />
          <path id="p9" d="M180 220 C300 180, 420 220, 520 300" />
          <path id="p10" d="M1260 220 C1140 180, 1020 220, 920 300" />
          <path id="p11" d="M180 680 C300 720, 420 680, 520 600" />
          <path id="p12" d="M1260 680 C1140 720, 1020 680, 920 600" />
          <path d="M400 120 C480 200, 560 260, 640 320" />
          <path d="M880 120 C800 200, 720 260, 640 320" />
          <path d="M400 780 C480 700, 560 640, 640 580" />
          <path d="M880 780 C800 700, 720 640, 640 580" />
        </g>

        {/* Flowing packets */}
        <g className="of-network-packets" filter="url(#of-glow)">
          <circle r="3.5" fill="#1d4ed8">
            <animateMotion dur="8s" repeatCount="indefinite" path="M100 450 C280 280, 460 280, 640 450" />
          </circle>
          <circle r="3.5" fill="#0f766e">
            <animateMotion dur="9s" begin="0.8s" repeatCount="indefinite" path="M640 450 C820 620, 1000 620, 1180 450" />
          </circle>
          <circle r="3" fill="#3b82f6">
            <animateMotion dur="7.5s" begin="1.4s" repeatCount="indefinite" path="M320 180 C420 300, 520 360, 640 450" />
          </circle>
          <circle r="3" fill="#14b8a6">
            <animateMotion dur="8.5s" begin="0.4s" repeatCount="indefinite" path="M960 720 C860 600, 760 540, 640 450" />
          </circle>
          <circle r="2.5" fill="#60a5fa">
            <animateMotion dur="10s" begin="2s" repeatCount="indefinite" path="M180 220 C300 180, 420 220, 520 300" />
          </circle>
          <circle r="2.5" fill="#2dd4bf">
            <animateMotion dur="9.5s" begin="1.1s" repeatCount="indefinite" path="M1260 680 C1140 720, 1020 680, 920 600" />
          </circle>
          <circle r="2.8" fill="#1d4ed8" opacity="0.85">
            <animateMotion dur="11s" begin="2.6s" repeatCount="indefinite" path="M100 450 C280 620, 460 620, 640 450" />
          </circle>
          <circle r="2.8" fill="#0f766e" opacity="0.85">
            <animateMotion dur="10.5s" begin="0.2s" repeatCount="indefinite" path="M640 450 C820 280, 1000 280, 1180 450" />
          </circle>
        </g>

        {/* Nodes — layered sizes, no labels */}
        <g filter="url(#of-glow)" className="of-network-nodes">
          <circle cx="640" cy="450" r="28" fill="#0f766e" fillOpacity="0.92" />
          <circle cx="640" cy="450" r="12" fill="#ecfdf5" fillOpacity="0.9" />

          <circle cx="100" cy="450" r="14" fill="#1d4ed8" fillOpacity="0.9" />
          <circle cx="1180" cy="450" r="14" fill="#1d4ed8" fillOpacity="0.9" />
          <circle cx="320" cy="180" r="11" fill="#3b82f6" />
          <circle cx="960" cy="180" r="11" fill="#3b82f6" />
          <circle cx="320" cy="720" r="11" fill="#14b8a6" />
          <circle cx="960" cy="720" r="11" fill="#14b8a6" />
          <circle cx="180" cy="220" r="8" fill="#60a5fa" />
          <circle cx="1260" cy="220" r="8" fill="#60a5fa" />
          <circle cx="180" cy="680" r="8" fill="#2dd4bf" />
          <circle cx="1260" cy="680" r="8" fill="#2dd4bf" />
          <circle cx="520" cy="300" r="7" fill="#93c5fd" />
          <circle cx="920" cy="300" r="7" fill="#93c5fd" />
          <circle cx="520" cy="600" r="7" fill="#5eead4" />
          <circle cx="920" cy="600" r="7" fill="#5eead4" />
          <circle cx="400" cy="120" r="6" fill="#bfdbfe" />
          <circle cx="880" cy="120" r="6" fill="#bfdbfe" />
          <circle cx="400" cy="780" r="6" fill="#99f6e4" />
          <circle cx="880" cy="780" r="6" fill="#99f6e4" />
          <circle cx="640" cy="320" r="9" fill="#1d4ed8" fillOpacity="0.75" />
          <circle cx="640" cy="580" r="9" fill="#0f766e" fillOpacity="0.75" />
        </g>

        {/* Soft pulse rings on hub */}
        <g className="of-network-pulses">
          <circle cx="640" cy="450" r="28" fill="none" stroke="#0f766e" strokeOpacity="0.35">
            <animate attributeName="r" values="28;56;28" dur="5.5s" repeatCount="indefinite" />
            <animate attributeName="stroke-opacity" values="0.35;0;0.35" dur="5.5s" repeatCount="indefinite" />
          </circle>
          <circle cx="640" cy="450" r="28" fill="none" stroke="#1d4ed8" strokeOpacity="0.2">
            <animate attributeName="r" values="28;72;28" dur="7s" begin="1.2s" repeatCount="indefinite" />
            <animate attributeName="stroke-opacity" values="0.22;0;0.22" dur="7s" begin="1.2s" repeatCount="indefinite" />
          </circle>
        </g>
      </svg>

      <style>{`
        @media (prefers-reduced-motion: reduce) {
          .of-network-packets,
          .of-network-pulses {
            display: none !important;
          }
        }
      `}</style>
    </div>
  )
}
