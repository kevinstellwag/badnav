/**
 * Het app-icoon: een leisteen vlak met een absurd kronkelende route van A naar B.
 * Wordt gebruikt door app/icon.tsx, app/apple-icon.tsx en /pwa-icon/[size].
 */
export function IconArt({ size, padded = false }: { size: number; padded?: boolean }) {
  // Bij maskable icons moet de inhoud binnen de "safe zone" (≈80%) blijven.
  const inner = padded ? size * 0.62 : size * 0.78;
  const radius = padded ? 0 : size * 0.22;
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundImage: "linear-gradient(160deg, #2a313c 0%, #161a21 100%)",
        borderRadius: radius,
      }}
    >
      <svg width={inner} height={inner} viewBox="0 0 100 100" fill="none">
        {/* de snelle route, saai en recht */}
        <path d="M22 80 L78 22" stroke="#6b7480" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 9" />
        {/* de slechtste route */}
        <path
          d="M22 80 C 8 60, 40 58, 30 40 C 20 22, 52 10, 56 32 C 60 54, 90 50, 70 70 C 56 84, 92 40, 78 22"
          stroke="#ffffff"
          strokeWidth="13"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M22 80 C 8 60, 40 58, 30 40 C 20 22, 52 10, 56 32 C 60 54, 90 50, 70 70 C 56 84, 92 40, 78 22"
          stroke="#f2542d"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="22" cy="80" r="8" fill="#ffffff" />
        <circle cx="22" cy="80" r="4" fill="#161a21" />
        <circle cx="78" cy="22" r="9" fill="#161a21" stroke="#ffffff" strokeWidth="4" />
      </svg>
    </div>
  );
}
