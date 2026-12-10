/**
 * Het app-icoon: een groene tegel met een sierlijke route van punt naar punt.
 * Wordt gebruikt door app/icon.tsx, app/apple-icon.tsx en /pwa-icon/[size].
 */
export function IconArt({ size, padded = false }: { size: number; padded?: boolean }) {
  // Bij maskable icons moet de inhoud binnen de "safe zone" (≈80%) blijven.
  const inner = padded ? size * 0.6 : size * 0.72;
  const radius = padded ? 0 : size * 0.22;
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(160deg, #1a9470 0%, #0b5c44 100%)",
        borderRadius: radius,
      }}
    >
      <svg width={inner} height={inner} viewBox="0 0 100 100" fill="none">
        {/* de route: één vloeiende bocht, van vertrek naar bestemming */}
        <path d="M20 80 C 40 78, 34 56, 52 50 S 74 30, 80 20" stroke="#ffffff" strokeWidth="9" strokeLinecap="round" />
        <circle cx="20" cy="80" r="9" fill="#ffffff" />
        <circle cx="20" cy="80" r="4" fill="#0f6b50" />
        <circle cx="80" cy="20" r="10" fill="#ffffff" />
        <circle cx="52" cy="50" r="5.5" fill="#bfe8d4" />
      </svg>
    </div>
  );
}
