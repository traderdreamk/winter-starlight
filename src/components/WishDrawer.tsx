import React, { useState, useEffect, useRef } from 'react';
import { MAX_USER_WISHES } from '../utils/storage';

interface WishDrawerProps {
  isOpen: boolean;
  currentWishCount: number;
  onClose: () => void;
  onSubmit: (text: string, signature: string) => void;
}

export const WishDrawer: React.FC<WishDrawerProps> = ({
  isOpen,
  currentWishCount,
  onClose,
  onSubmit,
}) => {
  const [text, setText] = useState('');
  const [signature, setSignature] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isOpen) {
      const id = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 220);
      return () => window.clearTimeout(id);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isFull = currentWishCount >= MAX_USER_WISHES;
  const trimmed = text.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed || isFull) return;
    onSubmit(trimmed, signature.trim());
    setText('');
    setSignature('');
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="寫下心願掛上樹梢"
      onClick={onClose}
    >
      <form
        className="paper-card wish-drawer-card"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="paper-inner-frame">
          <button
            type="button"
            className="paper-close-btn"
            onClick={onClose}
            aria-label="關閉"
          >
            ✕
          </button>

          <header className="hanging-card-header">
            <span className="hanging-card-index">HANG A WISH</span>
            <span className="hanging-card-subtitle">寫一句話，掛在樹梢上</span>
          </header>

          <div className="paper-divider" />

          {isFull ? (
            <p className="wish-limit-note">
              這棵樹梢已經掛滿 {MAX_USER_WISHES} 顆閃亮的心願了；點選任一顆粉色星願可以取下後再寫新的。
            </p>
          ) : (
            <>
              <textarea
                ref={textareaRef}
                className="wish-textarea"
                rows={4}
                maxLength={180}
                placeholder="寫下今年的聖誕願望，或任何想留給這個冬夜的一句話⋯⋯"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />

              <div className="wish-meta-row">
                <input
                  type="text"
                  className="wish-signature-input"
                  maxLength={24}
                  placeholder="落款（選填）"
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                />
                <span className="wish-char-count">{text.length}/180</span>
              </div>

              <div className="wish-actions">
                <button
                  type="submit"
                  className="enter-tree-btn"
                  disabled={!trimmed}
                >
                  <span>掛上樹梢</span>
                  <span>✦</span>
                </button>
              </div>
            </>
          )}
        </div>
      </form>
    </div>
  );
};
