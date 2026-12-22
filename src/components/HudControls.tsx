import React from 'react';
import { GIFT_CONTENT } from '../config/giftContent';
import { THEMES, type ThemeId } from '../config/themes';

interface HudControlsProps {
  readCardIds: string[];
  totalAuthorCards: number;
  wishCount: number;
  isMusicOn: boolean;
  themeId: ThemeId;
  isPureView: boolean;
  isExportingPostcard: boolean;
  allCardsRead: boolean;
  onToggleMusic: () => void;
  onCycleTheme: () => void;
  onOpenLetter: () => void;
  onOpenWishDrawer: () => void;
  onTriggerFireworks: () => void;
  onExportPostcard: () => void;
  onTogglePureView: () => void;
  onOpenFinale: () => void;
  onOpenNextUnreadCard: () => void;
}

export const HudControls: React.FC<HudControlsProps> = ({
  readCardIds,
  totalAuthorCards,
  wishCount,
  isMusicOn,
  themeId,
  isPureView,
  isExportingPostcard,
  allCardsRead,
  onToggleMusic,
  onCycleTheme,
  onOpenLetter,
  onOpenWishDrawer,
  onTriggerFireworks,
  onExportPostcard,
  onTogglePureView,
  onOpenFinale,
  onOpenNextUnreadCard,
}) => {
  const theme = THEMES[themeId];

  if (isPureView) {
    return (
      <div className="pure-view-exit-wrap">
        <button
          type="button"
          className="hud-icon-btn"
          onClick={onTogglePureView}
          aria-label="顯示介面"
          title="顯示介面"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <>
      <header className="hud-top">
        <div className="hud-brand">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
            <span className="hud-brand-title">{GIFT_CONTENT.siteTitle}</span>
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '0.68rem',
                letterSpacing: '0.2em',
                color: 'rgba(232, 207, 160, 0.56)',
                textTransform: 'uppercase',
              }}
            >
              EDITION 01 / 01 · 2026.12.25
            </span>
          </div>
          <button
            type="button"
            className="hud-dots-btn"
            onClick={allCardsRead ? onOpenFinale : onOpenNextUnreadCard}
            title={
              allCardsRead
                ? '重溫隱藏壓軸祝福'
                : '點擊拆開下一張樹上文字卡片'
            }
          >
            {Array.from({ length: totalAuthorCards }).map((_, idx) => {
              const card = GIFT_CONTENT.hangingCards[idx];
              const isLit = card ? readCardIds.includes(card.id) : false;
              return (
                <span
                  key={idx}
                  className={`hud-star-dot ${isLit ? 'is-lit' : ''}`}
                />
              );
            })}
            <span className="hud-dots-label">
              {allCardsRead
                ? '✦ 滿樹星光已點亮'
                : `樹梢卡片 ${readCardIds.length}/${totalAuthorCards}`}
            </span>
          </button>
        </div>

        <div className="hud-top-actions">
          <button
            type="button"
            className={`hud-icon-btn ${isMusicOn ? 'is-active' : ''}`}
            onClick={onToggleMusic}
            aria-label={isMusicOn ? '靜音音樂盒' : '開啟聖誕音樂盒'}
            title={isMusicOn ? '靜音' : '播放八音盒'}
          >
            {isMusicOn ? (
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 18V5l12-2v13" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 18V5l12-2v13" strokeLinecap="round" strokeLinejoin="round" opacity="0.45" />
                <path d="M3 3l18 18" strokeLinecap="round" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="hud-chip-btn"
            onClick={onCycleTheme}
            aria-label="切換光影氛圍"
            title="切換光影氛圍"
          >
            <span className="theme-swatch-dot" />
            <span>{theme.name}</span>
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={onOpenLetter}
            aria-label="重讀第一封信"
            title="重讀第一封祝福"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={onTogglePureView}
            aria-label="純淨欣賞模式"
            title="純淨欣賞模式"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A10.8 10.8 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </header>

      <footer className="hud-bottom">
        <p className="hud-gesture-tip">
          每點亮一張卡片，樹就為妳更亮一分 · 雙擊樹頂星有彩蛋
        </p>

        <div className="hud-bottom-bar">
          <button
            type="button"
            className="hud-primary-pill"
            onClick={onOpenWishDrawer}
          >
            <span>✦</span>
            <span>掛上心願{wishCount > 0 ? ` (${wishCount})` : ''}</span>
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={onTriggerFireworks}
            aria-label="綻放煙火"
            title="綻放星夜煙火"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M12 2v5M12 17v5M2 12h5M17 12h5M4.93 4.93l3.54 3.54M15.54 15.54l3.53 3.53M19.07 4.93l-3.53 3.54M8.47 15.54l-3.54 3.53" strokeLinecap="round" />
            </svg>
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            onClick={onExportPostcard}
            disabled={isExportingPostcard}
            aria-label="存成冬夜紀念卡"
            title="存成冬夜紀念卡 (PNG)"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </footer>
    </>
  );
};
