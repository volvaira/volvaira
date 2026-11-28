import { CopyButton } from './CopyButton';

export function Code({ children, copy }: { children: string; copy?: string }) {
  return (
    <div className="code">
      {children}
      <CopyButton value={copy ?? children} />
    </div>
  );
}
