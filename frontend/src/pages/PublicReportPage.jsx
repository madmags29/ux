import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import SEO from '../components/SEO';
import MultiReport from '../components/MultiReport';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function PublicReportPage() {
  const { id } = useParams();
  const [evaluation, setEvaluation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const loadReport = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${API_BASE}/api/evaluations/public/${encodeURIComponent(id)}`);
        const data = await res.json();
        if (!res.ok || !data.success || !data.evaluation) {
          throw new Error(data.error || 'Report not found or no longer available.');
        }
        if (active) setEvaluation(data.evaluation);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load this UX report.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadReport();
    return () => {
      active = false;
    };
  }, [id]);

  const handleDownloadPdf = async () => {
    if (!evaluation) return;
    setPdfLoading(true);
    try {
      const { generatePDF } = await import('../utils/generatePDF');
      await generatePDF(evaluation.screens || [], evaluation.aggregate || null);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
    } finally {
      setPdfLoading(false);
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '4rem 1rem', textAlign: 'center' }}>
        <SEO
          title="Shared UX Audit Report — RateMyUX"
          description="View a shared AI UX audit report generated on RateMyUX."
          canonicalPath={`/report/${id}`}
        />
        <div className="spinner" style={{ width: 38, height: 38, margin: '0 auto 1rem' }} />
        <p style={{ color: 'var(--text-secondary)' }}>Loading shared UX audit report...</p>
      </div>
    );
  }

  if (error || !evaluation) {
    return (
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '4rem 1rem', textAlign: 'center' }}>
        <SEO
          title="Report Not Found — RateMyUX"
          description="The requested shared UX report could not be found."
          canonicalPath={`/report/${id}`}
        />
        <div className="glass-card" style={{ padding: '2.5rem' }}>
          <h1 style={{ fontSize: '1.8rem', fontWeight: 800, marginBottom: '0.75rem' }}>
            Report Not Found
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
            {error || 'This UX audit link may have expired or been removed.'}
          </p>
          <Link to="/" className="btn btn-primary" style={{ textDecoration: 'none' }}>
            ⚡ Run Your Own Free UX Audit
          </Link>
        </div>
      </div>
    );
  }

  const titleName = evaluation.productName || evaluation.targetUrl || 'UX Evaluation';
  const scoreVal = typeof evaluation.overallScore === 'number' ? evaluation.overallScore.toFixed(1) : evaluation.overallScore;

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: '2rem 0 4rem' }}>
      <SEO
        title={`${titleName} — UX Audit Report (${scoreVal}/10) | RateMyUX`}
        description={evaluation.finalVerdict || `AI UX Audit report for ${titleName} scored across 11 usability dimensions, 10 Laws of UX, and Color Psychology.`}
        canonicalPath={`/report/${id}`}
      />

      <div className="glass-card" style={{ padding: '1.75rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <span style={{ display: 'inline-block', padding: '0.25rem 0.75rem', borderRadius: 99, background: 'rgba(99,102,241,0.12)', color: 'var(--accent)', fontWeight: 600, fontSize: '0.78rem', marginBottom: '0.5rem' }}>
              Shared RateMyUX Audit Report
            </span>
            <h1 style={{ fontSize: '1.85rem', fontWeight: 800, margin: '0 0 0.35rem' }}>
              {titleName}
            </h1>
            <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '0.85rem' }}>
              {evaluation.productCategory && <span>Category: <strong>{evaluation.productCategory}</strong></span>}
              {evaluation.screenCount && <span>Screens: <strong>{evaluation.screenCount}</strong></span>}
              {evaluation.timestamp && <span>Audited: <strong>{new Date(evaluation.timestamp).toLocaleDateString()}</strong></span>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            {scoreVal != null && (
              <div style={{ textAlign: 'center', padding: '0.6rem 1.1rem', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>Overall Score</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--accent)' }}>{scoreVal} / 10</div>
              </div>
            )}
            <button className="btn" onClick={handleDownloadPdf} disabled={pdfLoading} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {pdfLoading ? <><span className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} /> Generating PDF...</> : '⬇ Download PDF Report'}
            </button>
            <Link to="/" className="btn btn-primary" style={{ textDecoration: 'none' }}>
              ⚡ Audit Your Site
            </Link>
          </div>
        </div>

        {evaluation.finalVerdict && (
          <p style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 0 }}>
            {evaluation.finalVerdict}
          </p>
        )}
      </div>

      <MultiReport screens={evaluation.screens || []} aggregate={evaluation.aggregate || null} />

      <section className="glass-card" style={{ padding: '2rem', marginTop: '2rem', textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.35rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Need to improve your UX score or ship a redesign?
        </h2>
        <p style={{ color: 'var(--text-secondary)', maxWidth: 640, margin: '0 auto 1.25rem', lineHeight: 1.6 }}>
          Run your own free 11-dimension AI UX evaluation on RateMyUX, or partner with{' '}
          <a href="https://devdesigns.net" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 600 }}>
            DevDesigns.net
          </a>{' '}
          for high-converting product design and frontend engineering.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to="/" className="btn btn-primary" style={{ textDecoration: 'none' }}>
            ✨ Evaluate Another Product
          </Link>
          <a href="https://devdesigns.net" target="_blank" rel="noopener noreferrer" className="btn" style={{ textDecoration: 'none' }}>
            Visit DevDesigns.net ↗
          </a>
        </div>
      </section>
    </div>
  );
}
