
import { useEffect, useState } from 'react';
import './NewYearCelebration.css';

const START = new Date('2026-12-29T00:00:00+03:00').getTime();
const END = new Date('2027-01-03T00:00:00+03:00').getTime();

const PARTICLES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  x: (i * 37 + 13) % 100,
  y: (i * 53 + 19) % 100,
  delay: (i % 8) * 0.17,
  duration: 1.8 + (i % 5) * 0.3,
}));

export default function NewYearCelebration() {
  const [visible, setVisible] = useState(() => {
    const now = Date.now();
    return now >= START && now < END;
  });

  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) return;

    const exit = window.setTimeout(() => setExiting(true), 3000);
    const remove = window.setTimeout(() => setVisible(false), 4050);

    return () => {
      window.clearTimeout(exit);
      window.clearTimeout(remove);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`kavis-intro ${exiting ? 'kavis-intro--exit' : ''}`}
      role="status"
      aria-label="KAVİS 2027 yeni yıl kutlaması"
    >
      <div className="kavis-intro__grid" />
      <div className="kavis-intro__glow" />

      <div className="kavis-intro__particles" aria-hidden="true">
        {PARTICLES.map((particle) => (
          <span
            key={particle.id}
            className="kavis-intro__particle"
            style={{
              left: `${particle.x}%`,
              top: `${particle.y}%`,
              animationDelay: `${particle.delay}s`,
              animationDuration: `${particle.duration}s`,
            }}
          />
        ))}
      </div>

      <div className="kavis-intro__center">
        <div className="kavis-intro__orbit" aria-hidden="true">
          <div className="kavis-intro__orbit-ring kavis-intro__orbit-ring--one" />
          <div className="kavis-intro__orbit-ring kavis-intro__orbit-ring--two" />
          <div className="kavis-intro__orbit-ring kavis-intro__orbit-ring--three" />
        </div>

        <div className="kavis-intro__content">
          <div className="kavis-intro__brand">
            <span className="kavis-intro__brand-line" />
            KAVİS
            <span className="kavis-intro__brand-line" />
          </div>

          <div className="kavis-intro__year">2027</div>

          <div className="kavis-intro__separator" />

          <div className="kavis-intro__headline">
            YENİ BİR YIL. YENİ HEDEFLER.
          </div>

          <div className="kavis-intro__message">
            Birlikte daha ileri.
          </div>
        </div>
      </div>

      <div className="kavis-intro__bottom">
        <span>KAVİS</span>
        <span className="kavis-intro__bottom-indicator" />
        <span>2027</span>
      </div>
    </div>
  );
}
