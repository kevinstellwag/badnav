/**
 * Rotonde-pictogram met de echte afslag: je komt van onderen binnen, rijdt tegen de klok in
 * (rechts verkeer) en verlaat de rotonde bij de uitgang die je moet nemen.
 * `angle`: 0 = rechtdoor, +90 = rechts, −90 = links, −180 = keren.
 */
export default function RoundaboutIcon({
  angle,
  size = 24,
  strokeWidth = 2.4,
  className,
  leftHand = false,
}: {
  angle: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Links rijdend verkeer (VK): met de klok mee. */
  leftHand?: boolean;
}) {
  // Keren tekenen we net naast de ingang, anders vallen ingang en uitgang samen.
  let a = Math.max(-180, Math.min(180, angle));
  if (!leftHand && a < -160) a = -160;
  if (!leftHand && a > 160) a = 160;
  if (leftHand && a > 160) a = 160;
  if (leftHand && a < -160) a = -160;

  const cx = 12;
  const cy = 10.5;
  const r = 5.2;
  const arm = 9.8;
  const rad = (a * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const ex = cx + r * dx;
  const ey = cy + r * dy;
  const tx = cx + arm * dx;
  const ty = cy + arm * dy;
  // Boog vanaf de ingang (onderaan) naar de uitgang.
  const sweepDeg = leftHand ? 180 + a : 180 - a;
  const large = sweepDeg > 180 ? 1 : 0;
  const sweep = leftHand ? 1 : 0;
  // Pijlpunt op het eind van de uitgang.
  const px = -dy;
  const py = dx;
  const back = 3.4;
  const wing = 2.9;
  const b1 = [tx - back * dx + wing * px, ty - back * dy + wing * py];
  const b2 = [tx - back * dx - wing * px, ty - back * dy - wing * py];
  const f = (n: number) => n.toFixed(2);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <circle cx={cx} cy={cy} r={r} strokeOpacity={0.32} />
      <path
        d={`M ${cx} 23 L ${cx} ${f(cy + r)} A ${r} ${r} 0 ${large} ${sweep} ${f(ex)} ${f(ey)} L ${f(tx)} ${f(ty)}`}
      />
      <path d={`M ${f(b1[0])} ${f(b1[1])} L ${f(tx)} ${f(ty)} L ${f(b2[0])} ${f(b2[1])}`} />
    </svg>
  );
}
