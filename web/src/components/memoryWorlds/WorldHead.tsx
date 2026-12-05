import type { ReactNode } from 'react';

/**
 * The top row of a memory world: its heading and optional quiet extras (the
 * Stapel's position).
 */
export function WorldHead({
  heading,
  children,
}: {
  heading: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="memory-world-head">
      <h2>{heading}</h2>
      {children}
    </div>
  );
}
