import React, { useEffect } from 'react';
import type { HangingCardItem } from '../config/giftContent';
import type { UserWish } from '../utils/storage';

export type ActiveModalItem =
  | { kind: 'author-card'; card: HangingCardItem; index: number; total: number }
  | { kind: 'user-wish'; wish: UserWish };

interface CardModalProps {
  item: ActiveModalItem | null;
  onClose: () => void;
  onNavigateAuthorCard?: (direction: -1 | 1) => void;
  onDeleteWish?: (id: string) => void;
}

export const CardModal: React.FC<CardModalProps> = ({
  item,
  onClose,
  onNavigateAuthorCard,
  onDeleteWish,
}) => {
  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (item.kind === 'author-card' && onNavigateAuthorCard) {
        if (e.key === 'ArrowLeft') onNavigateAuthorCard(-1);
        if (e.key === 'ArrowRight') onNavigateAuthorCard(1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose, onNavigateAuthorCard]);

  if (!item) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <article
        className="paper-card hanging-paper-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="paper-inner-frame">
          <button
            type="button"
            className="paper-close-btn"
            onClick={onClose}
            aria-label="關閉卡片"
          >
            ✕
          </button>

          {item.kind === 'author-card' ? (
            <>
              <header className="hanging-card-header">
                <span className="hanging-card-index">
                  NO. {item.card.number} / {String(item.total).padStart(2, '0')}
                </span>
                <span className="hanging-card-subtitle">
                  {item.card.subtitle}
                </span>
              </header>

              <h3 className="hanging-card-title">{item.card.title}</h3>
              <div className="paper-divider" />

              <div className="hanging-card-body">
                {item.card.body.map((paragraph, idx) => (
                  <p key={idx}>{paragraph}</p>
                ))}
              </div>

              {item.card.signOff && (
                <p className="hanging-card-signoff">{item.card.signOff}</p>
              )}

              <footer className="hanging-card-nav">
                <button
                  type="button"
                  className="text-nav-btn"
                  onClick={() => onNavigateAuthorCard?.(-1)}
                >
                  ← 上一張
                </button>
                <span className="paper-ornament-sm">✦</span>
                <button
                  type="button"
                  className="text-nav-btn"
                  onClick={() => onNavigateAuthorCard?.(1)}
                >
                  下一張 →
                </button>
              </footer>
            </>
          ) : (
            <>
              <header className="hanging-card-header">
                <span className="hanging-card-index">TREE BRANCH WISH</span>
                <span className="hanging-card-subtitle">
                  掛在樹梢的心願 · {item.wish.createdAt}
                </span>
              </header>

              <div className="paper-divider" />

              <div className="hanging-card-body wish-body-text">
                <p>{item.wish.text}</p>
              </div>

              {item.wish.signature && (
                <p className="hanging-card-signoff">— {item.wish.signature}</p>
              )}

              <footer className="hanging-card-nav">
                <button
                  type="button"
                  className="text-nav-btn muted-danger"
                  onClick={() => {
                    onDeleteWish?.(item.wish.id);
                    onClose();
                  }}
                >
                  取下這張心願
                </button>
                <button
                  type="button"
                  className="text-nav-btn"
                  onClick={onClose}
                >
                  收好
                </button>
              </footer>
            </>
          )}
        </div>
      </article>
    </div>
  );
};
