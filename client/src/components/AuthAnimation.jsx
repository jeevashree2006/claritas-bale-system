import './AuthAnimation.css';

const STEPS = ['Waste arrives', 'Baled at the yard', 'Matched to oldest bill', 'Vendor paid'];

/**
 * Looping 12-second animation for the sign-in brand panel:
 * truck delivers waste → baler presses a bale → bale is matched FIFO to the oldest bill → vendor is paid.
 * Pure SVG + CSS (no video file); shows a still frame when the user prefers reduced motion.
 */
export default function AuthAnimation() {
  return (
    <figure className="auth-anim" aria-label="How Claritas works: waste arrives, is baled, matched to the oldest bill, and the vendor is paid">
      <svg viewBox="0 0 460 200" className="auth-anim__svg" aria-hidden="true">
        {/* ground */}
        <line x1="0" y1="176" x2="460" y2="176" className="aa-ground" />

        {/* vendor */}
        <g className="aa-vendor">
          <path d="M292 46 V22 l12 -8 v8 l12 -8 v8 l12 -8 V46 Z" className="aa-white-soft" />
          <rect x="298" y="34" width="6" height="6" className="aa-navy" />
          <rect x="310" y="34" width="6" height="6" className="aa-navy" />
          <text x="340" y="38" className="aa-label">Vendor</text>
        </g>
        <g className="aa-paid">
          <rect x="384" y="24" width="52" height="20" rx="10" className="aa-teal" />
          <text x="410" y="38" textAnchor="middle" className="aa-badge-text">Paid ✓</text>
        </g>

        {/* bills, oldest first */}
        <g className="aa-bills">
          <g className="aa-bill aa-bill--oldest">
            <rect x="330" y="66" width="120" height="28" rx="6" />
            <text x="342" y="84" className="aa-bill-text">Bill · 04 Nov</text>
          </g>
          <g className="aa-bill">
            <rect x="330" y="100" width="120" height="28" rx="6" />
            <text x="342" y="118" className="aa-bill-text">Bill · 19 Nov</text>
          </g>
          <g className="aa-bill">
            <rect x="330" y="134" width="120" height="28" rx="6" />
            <text x="342" y="152" className="aa-bill-text">Bill · 01 Dec</text>
          </g>
          <g className="aa-check">
            <circle cx="436" cy="80" r="9" className="aa-orange" />
            <path d="M431 80 l4 4 l6 -7" className="aa-tick" />
          </g>
        </g>

        {/* coin travelling from the paid bill to the vendor */}
        <g className="aa-coin">
          <circle cx="436" cy="80" r="11" className="aa-orange" />
          <text x="436" y="85" textAnchor="middle" className="aa-coin-text">₹</text>
        </g>

        {/* baler */}
        <g className="aa-baler">
          <path d="M168 64 h64 l-8 16 h-48 Z" className="aa-white-soft" />
          <rect x="166" y="80" width="68" height="96" rx="4" className="aa-steel" />
          <rect x="174" y="88" width="52" height="60" rx="2" className="aa-navy" />
          <rect x="176" y="90" width="48" height="8" rx="2" className="aa-press aa-orange" />
          <circle cx="200" cy="162" r="5" className="aa-teal" />
        </g>

        {/* loose material */}
        <g className="aa-pieces">
          <rect x="12" y="122" width="14" height="12" rx="2" className="aa-orange" />
          <rect x="30" y="116" width="12" height="18" rx="2" className="aa-white-soft" />
          <rect x="46" y="124" width="14" height="10" rx="2" className="aa-teal" />
        </g>

        {/* truck */}
        <g className="aa-truck">
          <rect x="2" y="134" width="66" height="30" rx="3" className="aa-white-soft" />
          <path d="M70 140 h20 l12 12 v12 h-32 Z" className="aa-orange" />
          <rect x="78" y="143" width="11" height="8" rx="1" className="aa-navy" />
          <circle cx="18" cy="168" r="8" className="aa-wheel" />
          <circle cx="86" cy="168" r="8" className="aa-wheel" />
        </g>

        {/* bale */}
        <g className="aa-bale">
          <rect x="238" y="140" width="40" height="32" rx="4" className="aa-bale-body" />
          <line x1="250" y1="140" x2="250" y2="172" className="aa-strap" />
          <line x1="266" y1="140" x2="266" y2="172" className="aa-strap" />
        </g>
      </svg>
      <figcaption className="auth-anim__steps">
        {STEPS.map((s, i) => (
          <span key={s} className={`auth-anim__step auth-anim__step--${i + 1}`}>{s}</span>
        ))}
      </figcaption>
    </figure>
  );
}
