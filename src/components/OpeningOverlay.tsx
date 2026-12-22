import React, { useState, useEffect } from 'react';
import { GIFT_CONTENT } from '../config/giftContent';

interface OpeningOverlayProps {
  stage: 'touch' | 'letter';
  onFirstTouch: () => void;
  onEnterTree: () => void;
}

export const OpeningOverlay: React.FC<OpeningOverlayProps> = ({
  stage,
  onFirstTouch,
  onEnterTree,
}) => {
  const [revealedCount, setRevealedCount] = useState(0);
  const { openingLetter } = GIFT_CONTENT;
  const totalSteps = openingLetter.paragraphs.length + 2;

  useEffect(() => {
    if (stage !== 'letter') {
      setRevealedCount(0);
      return;
    }
    setRevealedCount(1);
    const timers: number[] = [];
    for (let i = 2; i <= totalSteps; i++) {
      timers.push(
        window.setTimeout(() => {
          setRevealedCount((prev) => Math.max(prev, i));
        }, (i - 1) * 520)
      );
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [stage, totalSteps]);

  if (stage === 'touch') {
    return (
      <div
        className="opening-touch-screen"
        role="button"
        tabIndex={0}
        aria-label={GIFT_CONTENT.touchPromptHint}
        onClick={onFirstTouch}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onFirstTouch();
          }
        }}
      >
        <div className="touch-emblem">
          <div className="touch-ring" />
          <svg
            className="touch-star-svg"
            viewBox="0 0 64 64"
            width="44"
            height="44"
            aria-hidden="true"
          >
            <path
              d="M32 4 L35.5 28.5 L60 32 L35.5 35.5 L32 60 L28.5 35.5 L4 32 L28.5 28.5 Z"
              fill="currentColor"
            />
          </svg>
        </div>
        <p className="touch-year">{GIFT_CONTENT.yearLabel}</p>
        <h1 className="touch-title">{GIFT_CONTENT.touchPromptTitle}</h1>
        <p className="touch-hint">{GIFT_CONTENT.touchPromptHint}</p>
      </div>
    );
  }

  const allRevealed = revealedCount >= totalSteps;

  return (
    <div
      className="letter-stage-backdrop"
      onClick={() => {
        if (!allRevealed) {
          setRevealedCount(totalSteps);
        }
      }}
    >
      <article className="paper-card opening-paper-card" aria-label="聖誕祝福信件">
        <div className="paper-inner-frame">
          <header className="paper-header">
            <span className="paper-eyebrow">{openingLetter.eyebrow}</span>
            <span className="paper-ornament">✦</span>
          </header>

          <h2
            className={`paper-salutation ${revealedCount >= 1 ? 'is-visible' : ''}`}
          >
            {openingLetter.salutation}
          </h2>

          <div className="paper-body">
            {openingLetter.paragraphs.map((text, idx) => (
              <p
                key={idx}
                className={`paper-paragraph ${
                  revealedCount >= idx + 2 ? 'is-visible' : ''
                }`}
              >
                {text}
              </p>
            ))}
          </div>

          <footer
            className={`paper-footer ${
              revealedCount >= totalSteps ? 'is-visible' : ''
            }`}
          >
            <div className="paper-footer-meta">
              <div className="paper-sender-block">
                {openingLetter.senderName.trim() && (
                  <p className="paper-sender-name">
                    {openingLetter.senderName}
                  </p>
                )}
              </div>
              <div className="paper-signoff-block">
                <p className="paper-closing">{openingLetter.closing}</p>
                <p className="paper-date">{openingLetter.dateLabel}</p>
              </div>
            </div>

            <button
              type="button"
              className="enter-tree-btn"
              onClick={(e) => {
                e.stopPropagation();
                onEnterTree();
              }}
            >
              <span>{openingLetter.enterTreeButton}</span>
              <svg
                viewBox="0 0 20 20"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path
                  d="M4 10h12M11 5l5 5-5 5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </footer>

          {!allRevealed && (
            <p className="paper-skip-hint">輕觸信紙顯示全文</p>
          )}
        </div>
      </article>
    </div>
  );
};
