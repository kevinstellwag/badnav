/**
 * Het app-icoon: een geel omleidingsbord met een zwarte, nodeloos kronkelende pijl.
 * Wordt gebruikt door app/icon.tsx, app/apple-icon.tsx en /pwa-icon/[size].
 */
export function IconArt({ size, padded = false }: { size: number; padded?: boolean }) {
  // Bij maskable icons moet de inhoud binnen de "safe zone" (≈80%) blijven.
  const inner = padded ? size * 0.66 : size * 0.8;
  const radius = padded ? 0 : size * 0.22;
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#ffc800",
        borderRadius: radius,
      }}
    >
      <svg width={inner} height={inner} viewBox="0 0 100 100" fill="none">
        {/* rand van het bord */}
        <rect x="5" y="5" width="90" height="90" rx="16" stroke="#181714" strokeWidth="6" />
        {/* de kronkelroute */}
        <path
          d="M28 84 C 14 66, 44 62, 34 46 C 24 30, 52 22, 60 38 C 66 50, 80 46, 72 30"
          stroke="#181714"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* pijlpunt */}
        <path d="M60 24 L80 18 L76 39 Z" fill="#181714" stroke="#181714" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="28" cy="84" r="6" fill="#181714" />
      </svg>
    </div>
  );
}
