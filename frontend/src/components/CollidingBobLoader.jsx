import React from 'react';

const SHARDS = [
  { tx: '-58px', ty: '-30px', rot: '-140deg' },
  { tx: '58px', ty: '-30px', rot: '140deg' },
  { tx: '-72px', ty: '4px', rot: '-95deg' },
  { tx: '72px', ty: '4px', rot: '95deg' },
  { tx: '-44px', ty: '32px', rot: '-165deg' },
  { tx: '44px', ty: '32px', rot: '165deg' },
  { tx: '-18px', ty: '-40px', rot: '-65deg' },
  { tx: '18px', ty: '38px', rot: '120deg' },
];

export default function CollidingBobLoader({ label = 'Loading...', height = 108 }) {
  return (
    <div style={{ width: '100%' }}>
      <div className="bob-collide-stage" style={{ height: `${height}px` }} aria-hidden="true">
        <span className="bob-orb bob-orb--left" />
        <span className="bob-orb bob-orb--right" />
        <span className="bob-impact-ring" />
        {SHARDS.map((s, idx) => (
          <span
            key={idx}
            className="bob-shard"
            style={{ '--tx': s.tx, '--ty': s.ty, '--rot': s.rot }}
          />
        ))}
      </div>
      {label && (
        <div
          style={{
            fontSize: '0.84rem',
            color: '#475569',
            fontWeight: '700',
            textAlign: 'center',
          }}
        >
          {label}
        </div>
      )}
    </div>
  );
}
