import { findHighlightSegments } from '../../../shared/searchQuery.js';

interface HighlightTextProps {
  text: string;
  query: string;
  markClassName?: string;
}

export function HighlightText({
  text,
  query,
  markClassName = 'rounded bg-amber-200/80 px-0.5 text-slate-950',
}: HighlightTextProps) {
  if (!query.trim()) {
    return <>{text}</>;
  }
  const segments = findHighlightSegments(text, query);
  return (
    <>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark key={i} className={markClassName}>
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}
