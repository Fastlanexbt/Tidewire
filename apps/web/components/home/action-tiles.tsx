import Link from 'next/link';
import { NavIcon } from '@/components/app/nav-icon';
import { AddCash } from './add-cash';
import { TILE_BOX, TILE_LABEL } from './tile-styles';

const TILES = [
  { href: '/send', label: 'Send', icon: 'M4 12l16-8-6 16-3-7z' },
  { href: '/receive', label: 'Receive', icon: 'M12 4v11M7 11l5 5 5-5M5 20h14' },
  { href: '/swap', label: 'Swap', icon: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4' },
] as const;

/** The four things a wallet does: Send, Receive, Swap and Add cash, four rounded squares with the label underneath. */
export function ActionTiles({
  address,
  tokenSymbol,
}: {
  address: string | null;
  tokenSymbol: string;
}) {
  return (
    <ul aria-label="Actions" className="grid grid-cols-4 gap-2">
      {TILES.map((tile) => (
        <li key={tile.href} className="flex justify-center">
          <Link
            href={tile.href}
            className="group flex min-h-11 min-w-16 flex-col items-center gap-2"
          >
            <span className={TILE_BOX}>
              <NavIcon path={tile.icon} />
            </span>
            <span className={TILE_LABEL}>{tile.label}</span>
          </Link>
        </li>
      ))}
      <li className="flex justify-center">
        <AddCash address={address} tokenSymbol={tokenSymbol} />
      </li>
    </ul>
  );
}
