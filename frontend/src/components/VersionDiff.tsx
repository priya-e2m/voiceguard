import { diffText, type DiffPart } from '../lib/diff';

interface VersionDiffProps {
  fromLabel: string;
  toLabel: string;
  fromText?: string;
  toText?: string;
  parts?: DiffPart[];
}

export function VersionDiff({ fromLabel, toLabel, fromText = '', toText = '', parts }: VersionDiffProps) {
  const diffParts = parts ?? diffText(fromText, toText);

  return (
    <div className="version-diff-box">
      <div className="version-diff-head">
        <span>{fromLabel}</span>
        <span>→</span>
        <b>{toLabel}</b>
      </div>
      <div className="diff-view">
        {diffParts.map((part, idx) => {
          if (part.kind === 'delete') {
            return <del key={idx}>{part.value}</del>;
          }
          if (part.kind === 'insert') {
            return <ins key={idx}>{part.value}</ins>;
          }
          return <span key={idx}>{part.value}</span>;
        })}
      </div>
    </div>
  );
}
