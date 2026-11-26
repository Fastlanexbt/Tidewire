'use client';

import QRCode from 'qrcode';
import { useMemo } from 'react';

/**
 * A QR code for a link, drawn as inline SVG paths (no image, no innerHTML). The quiet zone is part of the viewBox.
 * `label` is the accessible name; the link itself is always shown as text next to it, so the code is a convenience.
 */
export function QrCode({
  value,
  label,
  size = 160,
}: {
  value: string;
  label: string;
  size?: number;
}) {
  const { path, dimension } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const modules = qr.modules.size;
    const quiet = 3;
    const parts: string[] = [];
    for (let row = 0; row < modules; row++) {
      for (let col = 0; col < modules; col++) {
        if (qr.modules.get(row, col)) parts.push(`M${col + quiet} ${row + quiet}h1v1h-1z`);
      }
    }
    return { path: parts.join(''), dimension: modules + quiet * 2 };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${dimension} ${dimension}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="rounded-md border border-border bg-white"
    >
      <rect width={dimension} height={dimension} fill="#ffffff" />
      <path d={path} fill="#1C1A17" />
    </svg>
  );
}
