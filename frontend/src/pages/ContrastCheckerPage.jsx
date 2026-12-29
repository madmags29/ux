import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import SEO from '../components/SEO';

const PRESET_PAIRS = [
  { name: 'Indigo on White', fg: '#4F46E5', bg: '#FFFFFF' },
  { name: 'Slate on Off-White', fg: '#1E293B', bg: '#F8FAFC' },
  { name: 'Emerald on Dark', fg: '#34D399', bg: '#0F172A' },
  { name: 'Amber Warning', fg: '#92400E', bg: '#FEF3C7' },
  { name: 'Low Contrast Trap', fg: '#94A3B8', bg: '#F1F5F9' },
];

function normalizeHex(value) {
  const cleaned = value.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return (
      '#' +
      cleaned
        .split('')
        .map((c) => c + c)
        .join('')
        .toUpperCase()
    );
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned.toUpperCase();
  }
  return null;
}

function hexToRgb(hex) {
  const norm = normalizeHex(hex);
  if (!norm) return null;
  const intVal = parseInt(norm.slice(1), 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

function relativeLuminance({ r, g, b }) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function getContrastRatio(fgHex, bgHex) {
  const fgRgb = hexToRgb(fgHex);
  const bgRgb = hexToRgb(bgHex);
  if (!fgRgb || !bgRgb) return 1;
  const l1 = relativeLuminance(fgRgb);
  const l2 = relativeLuminance(bgRgb);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function getColorPsychologyInsight(fgHex, bgHex) {
  const fg = hexToRgb(fgHex) || { r: 79, g: 70, b: 229 };
  const bg = hexToRgb(bgHex) || { r: 255, g: 255, b: 255 };
  const bgLum = relativeLuminance(bg);
  const isDarkSurface = bgLum < 0.25;

  const max = Math.max(fg.r, fg.g, fg.b);
  const min = Math.min(fg.r, fg.g, fg.b);
  const delta = max - min;
  let hueMood = 'Neutral & Balanced';
  let hueNote = 'Low-chroma grays keep cognitive load low and let primary CTAs stand out.';

  if (delta > 28) {
    if (fg.r >= fg.g && fg.r >= fg.b) {
      if (fg.g > 140) {
        hueMood = 'Warm Optimism & Energy (Amber / Gold)';
        hueNote = 'Draws quick visual attention for highlights, badges, and caution states without feeling harsh.';
      } else {
        hueMood = 'Urgency & Passion (Red / Coral)';
        hueNote = 'Triggers immediate action and emotional intensity — best reserved for errors, alerts, or high-priority CTAs.';
      }
    } else if (fg.g >= fg.r && fg.g >= fg.b) {
      hueMood = 'Growth, Trust & Confirmation (Green / Emerald)';
      hueNote = 'Signals safety, financial clarity, and task completion; reduces friction near checkout and form actions.';
    } else {
      if (fg.r > 120) {
        hueMood = 'Creativity & Premium Craft (Violet / Indigo)';
        hueNote = 'Balances technical authority with modern originality, ideal for SaaS brands and AI workflows.';
      } else {
        hueMood = 'Reliability & Calm Focus (Blue / Cyan)';
        hueNote = 'Communicates stability and clarity; consistently performs well for enterprise links and navigation.';
      }
    }
  }

  return {
    hueMood,
    hueNote,
    surfaceNote: isDarkSurface
      ? 'Dark surface reduces glare in low-light sessions, but requires crisp contrast (>= 4.5:1) to prevent halation on thin fonts.'
      : 'Light surface maximizes daytime scannability and perceived openness, especially for long-form reading and forms.',
  };
}

export default function ContrastCheckerPage() {
  const [fgColor, setFgColor] = useState('#4F46E5');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [fgInput, setFgInput] = useState('#4F46E5');
  const [bgInput, setBgInput] = useState('#FFFFFF');

  const ratio = useMemo(() => getContrastRatio(fgColor, bgColor), [fgColor, bgColor]);
  const psychology = useMemo(() => getColorPsychologyInsight(fgColor, bgColor), [fgColor, bgColor]);

  const handleFgText = (val) => {
    setFgInput(val);
    const norm = normalizeHex(val);
    if (norm) setFgColor(norm);
  };

  const handleBgText = (val) => {
    setBgInput(val);
    const norm = normalizeHex(val);
    if (norm) setBgColor(norm);
  };

  const applyPreset = (fg, bg) => {
    setFgColor(fg);
    setBgColor(bg);
    setFgInput(fg);
    setBgInput(bg);
  };

  const swapColors = () => {
    setFgColor(bgColor);
    setBgColor(fgColor);
    setFgInput(bgColor);
    setBgInput(fgColor);
  };

  const checks = [
    { label: 'WCAG AA Normal Text', req: '4.5:1', pass: ratio >= 4.5 },
    { label: 'WCAG AA Large Text', req: '3.0:1', pass: ratio >= 3.0 },
    { label: 'WCAG AAA Normal Text', req: '7.0:1', pass: ratio >= 7.0 },
    { label: 'WCAG AAA Large Text', req: '4.5:1', pass: ratio >= 4.5 },
  ];

  const ratingLabel =
    ratio >= 7 ? 'AAA Excellent' : ratio >= 4.5 ? 'AA Pass' : ratio >= 3 ? 'AA Large Only' : 'Fail — Low Contrast';
  const ratingColor =
    ratio >= 4.5 ? '#10b981' : ratio >= 3 ? '#f59e0b' : '#ef4444';

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: '2rem 0 4rem' }}>
      <SEO
        title="WCAG Color Contrast & Color Psychology Checker — RateMyUX"
        description="Free WCAG 2.2 AA and AAA color contrast ratio calculator with instant Color Psychology insights for UI designers and frontend teams."
        url="/contrast-checker"
      />

      <header style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <span style={{ display: 'inline-block', padding: '0.3rem 0.9rem', borderRadius: 99, background: 'rgba(99,102,241,0.12)', color: 'var(--accent)', fontWeight: 600, fontSize: '0.82rem', marginBottom: '0.75rem' }}>
          Free Accessibility &amp; Color Tool
        </span>
        <h1 style={{ fontSize: '2.4rem', fontWeight: 800, marginBottom: '0.75rem' }}>
          WCAG Contrast &amp; Color Psychology Checker
        </h1>
        <p style={{ color: 'var(--text-secondary)', maxWidth: 680, margin: '0 auto', lineHeight: 1.65 }}>
          Verify foreground and background readability against WCAG 2.2 AA/AAA thresholds while understanding the emotional signal your palette sends to users.
        </p>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center', marginBottom: '1.75rem' }}>
        {PRESET_PAIRS.map((p) => (
          <button
            key={p.name}
            type="button"
            className="btn"
            onClick={() => applyPreset(p.fg, p.bg)}
            style={{ fontSize: '0.82rem', padding: '0.4rem 0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}
          >
            <span style={{ width: 14, height: 14, borderRadius: 4, background: p.fg, border: '1px solid rgba(128,128,128,0.4)' }} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <div className="glass-card" style={{ padding: '1.75rem' }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '1.25rem' }}>Color Controls</h2>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.45rem' }}>
              Foreground (Text / Icon)
            </label>
            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
              <input
                type="color"
                aria-label="Foreground color picker"
                value={fgColor}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setFgColor(val);
                  setFgInput(val);
                }}
                style={{ width: 48, height: 42, border: 'none', borderRadius: 8, cursor: 'pointer', background: 'transparent' }}
              />
              <input
                type="text"
                className="input-field"
                value={fgInput}
                onChange={(e) => handleFgText(e.target.value)}
                placeholder="#4F46E5"
                style={{ flex: 1, fontFamily: 'monospace' }}
              />
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.45rem' }}>
              Background (Surface)
            </label>
            <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
              <input
                type="color"
                aria-label="Background color picker"
                value={bgColor}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setBgColor(val);
                  setBgInput(val);
                }}
                style={{ width: 48, height: 42, border: 'none', borderRadius: 8, cursor: 'pointer', background: 'transparent' }}
              />
              <input
                type="text"
                className="input-field"
                value={bgInput}
                onChange={(e) => handleBgText(e.target.value)}
                placeholder="#FFFFFF"
                style={{ flex: 1, fontFamily: 'monospace' }}
              />
            </div>
          </div>

          <button type="button" className="btn" onClick={swapColors} style={{ width: '100%', fontWeight: 600 }}>
            ⇄ Swap Foreground &amp; Background
          </button>

          <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Contrast Ratio</span>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: ratingColor }}>
                {ratio.toFixed(2)}:1
              </span>
            </div>
            <div style={{ display: 'inline-block', padding: '0.25rem 0.7rem', borderRadius: 99, background: `${ratingColor}20`, color: ratingColor, fontWeight: 700, fontSize: '0.82rem', marginBottom: '1rem' }}>
              {ratingLabel}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
              {checks.map((c) => (
                <div
                  key={c.label}
                  style={{
                    padding: '0.65rem 0.75rem',
                    borderRadius: 10,
                    background: 'var(--bg-secondary)',
                    border: `1px solid ${c.pass ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}`,
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{c.label}</div>
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: c.pass ? '#10b981' : '#ef4444', marginTop: 2 }}>
                    {c.pass ? '✓ PASS' : '✕ FAIL'} ({c.req})
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div
            className="glass-card"
            style={{
              padding: '2rem',
              background: bgColor,
              color: fgColor,
              border: '1px solid var(--border-color)',
            }}
          >
            <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.08em', opacity: 0.85, marginBottom: '0.5rem', fontWeight: 700 }}>
              Live Component Preview
            </div>
            <h3 style={{ fontSize: '1.65rem', fontWeight: 800, color: fgColor, marginBottom: '0.65rem' }}>
              Clear visual hierarchy starts with legible contrast.
            </h3>
            <p style={{ fontSize: '1rem', lineHeight: 1.65, color: fgColor, marginBottom: '1.25rem' }}>
              Body copy at 16px requires at least a 4.5:1 ratio to meet WCAG 2.2 AA standards so users can scan product value without eye strain.
            </p>
            <span
              style={{
                display: 'inline-block',
                padding: '0.55rem 1.15rem',
                borderRadius: 8,
                border: `2px solid ${fgColor}`,
                fontWeight: 700,
                fontSize: '0.9rem',
                color: fgColor,
              }}
            >
              Sample Outlined Action
            </span>
          </div>

          <div className="glass-card" style={{ padding: '1.5rem' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.6rem' }}>
              🎨 Color Psychology Insight
            </h3>
            <div style={{ fontWeight: 700, color: 'var(--accent)', fontSize: '0.95rem', marginBottom: '0.4rem' }}>
              {psychology.hueMood}
            </div>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '0.65rem' }}>
              {psychology.hueNote}
            </p>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55, margin: 0 }}>
              {psychology.surfaceNote}
            </p>
          </div>
        </div>
      </div>

      <section className="glass-card" style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.35rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Want a full 11-dimension AI UX &amp; Color Psychology audit?
        </h2>
        <p style={{ color: 'var(--text-secondary)', maxWidth: 620, margin: '0 auto 1.25rem', lineHeight: 1.6 }}>
          Paste your live URL or upload screenshots on RateMyUX to evaluate contrast, 10 Laws of UX, visual hierarchy, and conversion friction in seconds. Need hands-on design engineering? Visit{' '}
          <a href="https://devdesigns.net" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 600 }}>
            DevDesigns.net
          </a>.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to="/" className="btn btn-primary" style={{ textDecoration: 'none' }}>
            ✨ Run Full AI UX Audit
          </Link>
          <a href="https://devdesigns.net" target="_blank" rel="noopener noreferrer" className="btn" style={{ textDecoration: 'none' }}>
            Explore DevDesigns.net ↗
          </a>
        </div>
      </section>
    </div>
  );
}
