import { useState } from 'react';

const FEEDBACK_TAGS = [
  'Accurate UX Insights',
  'Laws of UX Helpful',
  'Color Psychology Clear',
  'PDF Report Useful',
  'Needs More Detail',
];

const RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent!',
};

const API_URL = import.meta.env.VITE_API_URL || '';

export default function FeedbackModal({ isOpen, token, targetUrl, productName, overallScore, onSubmitted }) {
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState([]);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!rating) {
      setError('Please select a star rating before viewing your report.');
      return;
    }
    if (comment.trim().length < 3) {
      setError('Please share a brief comment (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const tkn = token || localStorage.getItem('userToken') || '';
      const res = await fetch(`${API_URL}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(tkn ? { Authorization: `Bearer ${tkn}` } : {}),
        },
        body: JSON.stringify({
          rating,
          tags: selectedTags,
          comment: comment.trim(),
          targetUrl,
          productName,
          overallScore,
        }),
      });
      const raw = await res.text();
      let data = {};
      try { data = JSON.parse(raw); } catch { throw new Error(`Server returned HTTP ${res.status}`); }
      if (!res.ok) throw new Error(data.error || 'Failed to submit feedback.');
      onSubmitted();
    } catch (err) {
      setError(err.message || 'Could not submit feedback. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeRating = hoverRating || rating;

  return (
    <div
      className="feedback-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <style>{`
        .feedback-modal-card {
          background: #ffffff;
          color: #0f172a;
          border: 1px solid rgba(99, 102, 241, 0.22);
          border-radius: 20px;
          width: 100%;
          max-width: 470px;
          padding: 2rem;
          box-shadow: 0 25px 60px rgba(15, 23, 42, 0.2);
        }
        [data-theme="dark"] .feedback-modal-card {
          background: linear-gradient(135deg, #0f1120 0%, #1a1035 100%);
          color: #ffffff;
          border-color: rgba(108, 92, 231, 0.35);
          box-shadow: 0 25px 60px rgba(0, 0, 0, 0.65);
        }
        .feedback-textarea {
          width: 100%;
          padding: 0.75rem 1rem;
          border-radius: 10px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          color: #0f172a;
          font-size: 0.9rem;
          font-family: inherit;
          resize: vertical;
          box-sizing: border-box;
          outline: none;
        }
        .feedback-textarea:focus {
          border-color: #6c5ce7;
          box-shadow: 0 0 0 3px rgba(108, 92, 231, 0.15);
        }
        [data-theme="dark"] .feedback-textarea {
          background: rgba(0, 0, 0, 0.28);
          border-color: rgba(255, 255, 255, 0.15);
          color: #ffffff;
        }
        .feedback-tag-chip {
          padding: 0.35rem 0.75rem;
          border-radius: 20px;
          font-size: 0.78rem;
          font-weight: 600;
          cursor: pointer;
          border: 1px solid #cbd5e1;
          background: #f1f5f9;
          color: #475569;
          transition: all 0.2s ease;
        }
        [data-theme="dark"] .feedback-tag-chip {
          border-color: rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.05);
          color: rgba(255, 255, 255, 0.75);
        }
        .feedback-tag-chip.active {
          background: rgba(108, 92, 231, 0.15);
          border-color: #6c5ce7;
          color: #6c5ce7;
        }
        [data-theme="dark"] .feedback-tag-chip.active {
          background: rgba(108, 92, 231, 0.3);
          border-color: #a855f7;
          color: #ffffff;
        }
      `}</style>

      <div className="feedback-modal-card">
        <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
          <div style={{ display: 'inline-block', padding: '0.25rem 0.75rem', borderRadius: '20px', background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', fontSize: '0.75rem', fontWeight: 700, marginBottom: '0.6rem' }}>
            ✅ REPORT GENERATED {typeof overallScore === 'number' && overallScore > 0 ? `• SCORE ${overallScore}/100` : ''}
          </div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.35rem', color: 'inherit' }}>
            Quick Feedback Before Viewing
          </h2>
          <p style={{ fontSize: '0.85rem', opacity: 0.75, margin: 0, lineHeight: 1.5 }}>
            Please share a quick rating &amp; comment (required) to unlock your full UX report and PDF download.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          {/* Star Rating */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '2rem',
                    lineHeight: 1,
                    padding: '0.15rem',
                    color: star <= activeRating ? '#f59e0b' : '#cbd5e1',
                    transform: star <= activeRating ? 'scale(1.1)' : 'scale(1)',
                    transition: 'transform 0.15s ease, color 0.15s ease',
                  }}
                >
                  ★
                </button>
              ))}
            </div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, minHeight: '1.1rem', color: activeRating ? '#f59e0b' : 'inherit', opacity: activeRating ? 1 : 0.6 }}>
              {activeRating ? RATING_LABELS[activeRating] : 'Tap a star to rate (Required)'}
            </div>
          </div>

          {/* Optional Quick Tags */}
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.5rem', opacity: 0.85 }}>
              What stood out? (Optional)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {FEEDBACK_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`feedback-tag-chip ${selectedTags.includes(tag) ? 'active' : ''}`}
                >
                  {selectedTags.includes(tag) ? '✓ ' : ''}{tag}
                </button>
              ))}
            </div>
          </div>

          {/* Required Comment */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem', opacity: 0.85 }}>
              Your Feedback <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <textarea
              className="feedback-textarea"
              rows={3}
              placeholder="What did you find most useful, or what can we improve?"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              required
            />
          </div>

          {error && (
            <div style={{ padding: '0.65rem 0.9rem', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#ef4444', fontSize: '0.84rem' }}>
              ⚠️ {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: '100%',
              padding: '0.85rem',
              borderRadius: '10px',
              border: 'none',
              background: submitting ? 'rgba(108,92,231,0.5)' : 'linear-gradient(135deg, #6c5ce7 0%, #a855f7 100%)',
              color: '#fff',
              fontWeight: 700,
              fontSize: '0.96rem',
              cursor: submitting ? 'not-allowed' : 'pointer',
              boxShadow: submitting ? 'none' : '0 4px 20px rgba(108, 92, 231, 0.35)',
            }}
          >
            {submitting ? 'Submitting...' : 'Submit Feedback & Unlock Report →'}
          </button>
        </form>
      </div>
    </div>
  );
}
