import React from 'react';
import { GIFT_CONTENT } from '../config/giftContent';

interface FinaleOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FinaleOverlay: React.FC<FinaleOverlayProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;
  const { finaleWhisper } = GIFT_CONTENT;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <article
        className="paper-card finale-paper-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="paper-inner-frame">
          <span className="finale-star-mark">✦</span>
          <p className="paper-eyebrow">{finaleWhisper.eyebrow}</p>
          <h3 className="hanging-card-title">{finaleWhisper.title}</h3>
          <div className="paper-divider" />
          <p className="finale-message">{finaleWhisper.message}</p>
          <p className="finale-signoff">{finaleWhisper.signOff}</p>
          <button type="button" className="enter-tree-btn" onClick={onClose}>
            繼續欣賞星夜
          </button>
        </div>
      </article>
    </div>
  );
};
