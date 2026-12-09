import { ImageResponse } from "next/og";
import { IconArt } from "@/lib/icon-art";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// iOS rondt zelf de hoeken af, dus hier een vol vlak.
export default function AppleIcon() {
  return new ImageResponse(<IconArt size={180} padded />, size);
}
