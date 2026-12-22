import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GIFT_CONTENT } from './config/giftContent';
import { THEMES, THEME_ORDER, type ThemeId } from './config/themes';
import { StarlightTreeScene, type OrnamentPickEvent } from './engine/treeScene';
import { ChristmasAudioEngine } from './engine/audioEngine';
import { exportKeepsakePostcard } from './engine/postcardExport';
import {
  loadReadCardIds,
  saveReadCardIds,
  loadUserWishes,
  saveUserWishes,
  type UserWish,
} from './utils/storage';
import { OpeningOverlay } from './components/OpeningOverlay';
import { CardModal, type ActiveModalItem } from './components/CardModal';
import { WishDrawer } from './components/WishDrawer';
import { FinaleOverlay } from './components/FinaleOverlay';
import { HudControls } from './components/HudControls';

export const App: React.FC = () => {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<StarlightTreeScene | null>(null);
  const audioRef = useRef<ChristmasAudioEngine | null>(null);

  const [stage, setStage] = useState<'touch' | 'letter' | 'tree'>('touch');
  const [themeId, setThemeId] = useState<ThemeId>('champagne-gold');
  const [isMusicOn, setIsMusicOn] = useState(false);
  const [isPureView, setIsPureView] = useState(false);

  const [readCardIds, setReadCardIds] = useState<string[]>(() =>
    loadReadCardIds()
  );
  const [wishes, setWishes] = useState<UserWish[]>(() => loadUserWishes());
  const [activeModal, setActiveModal] = useState<ActiveModalItem | null>(null);
  const [isWishDrawerOpen, setIsWishDrawerOpen] = useState(false);
  const [isFinaleOpen, setIsFinaleOpen] = useState(false);
  const [hasTriggeredFinale, setHasTriggeredFinale] = useState(false);
  const [isExportingPostcard, setIsExportingPostcard] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const wishesRef = useRef<UserWish[]>(wishes);
  wishesRef.current = wishes;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  const markCardAsRead = useCallback(
    (cardId: string) => {
      setReadCardIds((prev) => {
        if (prev.includes(cardId)) return prev;
        const next = [...prev, cardId];
        saveReadCardIds(next);
        return next;
      });
    },
    []
  );

  const openAuthorCardByIndex = useCallback(
    (index: number) => {
      const cards = GIFT_CONTENT.hangingCards;
      const safeIndex = ((index % cards.length) + cards.length) % cards.length;
      const card = cards[safeIndex];
      markCardAsRead(card.id);
      sceneRef.current?.focusOrnament('author-card', card.id);
      audioRef.current?.playChime(81);
      setActiveModal({
        kind: 'author-card',
        card,
        index: safeIndex,
        total: cards.length,
      });
    },
    [markCardAsRead]
  );

  const handleOrnamentPick = useCallback(
    (event: OrnamentPickEvent) => {
      if (event.kind === 'tree-star') {
        audioRef.current?.playChime(84);
        showToast('✦ 樹頂星光為妳綻放');
        return;
      }

      if (event.kind === 'author-card') {
        const idx = GIFT_CONTENT.hangingCards.findIndex(
          (c) => c.id === event.id
        );
        if (idx !== -1) {
          openAuthorCardByIndex(idx);
        }
        return;
      }

      if (event.kind === 'user-wish') {
        const wish = wishesRef.current.find((w) => w.id === event.id);
        if (wish) {
          sceneRef.current?.focusOrnament('user-wish', wish.id);
          audioRef.current?.playChime(83);
          setActiveModal({ kind: 'user-wish', wish });
        }
      }
    },
    [openAuthorCardByIndex, showToast]
  );

  // Initialize Three.js scene and audio engine once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const audio = new ChristmasAudioEngine();
    audioRef.current = audio;

    const treeScene = new StarlightTreeScene(
      host,
      GIFT_CONTENT.hangingCards,
      readCardIds,
      wishes,
      handleOrnamentPick
    );
    sceneRef.current = treeScene;

    return () => {
      treeScene.dispose();
      sceneRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync read state to 3D ornament halos
  useEffect(() => {
    sceneRef.current?.updateReadCards(readCardIds);
  }, [readCardIds]);

  // Sync theme to CSS variables & Three.js shaders
  useEffect(() => {
    const theme = THEMES[themeId];
    const root = document.documentElement;
    root.style.setProperty('--bg-top', theme.bgTop);
    root.style.setProperty('--bg-bottom', theme.bgBottom);
    root.style.setProperty('--accent', theme.accentHex);
    root.style.setProperty('--accent-soft', theme.accentSoftHex);
    sceneRef.current?.setTheme(themeId);
  }, [themeId]);

  const allCardsRead =
    readCardIds.length >= GIFT_CONTENT.hangingCards.length &&
    GIFT_CONTENT.hangingCards.length > 0;

  const handleCloseModal = useCallback(() => {
    setActiveModal(null);
    sceneRef.current?.clearFocus();

    // If all author cards were just read for the first time, unveil the hidden finale!
    if (allCardsRead && !hasTriggeredFinale) {
      setHasTriggeredFinale(true);
      window.setTimeout(() => {
        sceneRef.current?.triggerHeartBloom();
        sceneRef.current?.triggerFireworks();
        audioRef.current?.playChime(86);
        setIsFinaleOpen(true);
      }, 420);
    }
  }, [allCardsRead, hasTriggeredFinale]);

  const handleFirstTouch = async () => {
    const started = await audioRef.current?.start();
    if (started) {
      setIsMusicOn(true);
    }
    setStage('letter');
  };

  const handleEnterTree = () => {
    setStage('tree');
    sceneRef.current?.enterTreeMode();
    audioRef.current?.playChime(79);
  };

  const handleToggleMusic = async () => {
    const active = await audioRef.current?.toggle();
    setIsMusicOn(Boolean(active));
  };

  const handleCycleTheme = () => {
    const idx = THEME_ORDER.indexOf(themeId);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    setThemeId(next);
    showToast(`切換氛圍 · ${THEMES[next].name}`);
  };

  const handleAddWish = (text: string, signature: string) => {
    const now = new Date();
    const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}.${String(now.getDate()).padStart(2, '0')}`;

    const newWish: UserWish = {
      id: `wish-${Date.now()}`,
      text,
      signature,
      createdAt: dateStr,
    };

    const next = [...wishes, newWish];
    setWishes(next);
    saveUserWishes(next);
    sceneRef.current?.setUserWishes(next, true);
    audioRef.current?.playChime(84);
    showToast('✦ 妳的心願已掛上樹梢');
  };

  const handleDeleteWish = (id: string) => {
    const next = wishes.filter((w) => w.id !== id);
    setWishes(next);
    saveUserWishes(next);
    sceneRef.current?.setUserWishes(next, false);
    showToast('已取下這張樹梢心願');
  };

  const handleTriggerFireworks = () => {
    sceneRef.current?.triggerFireworks();
    audioRef.current?.playChime(84);
  };

  const handleExportPostcard = async () => {
    if (!sceneRef.current || isExportingPostcard) return;
    setIsExportingPostcard(true);
    try {
      const dataUrl = sceneRef.current.captureFrameDataUrl();
      const latestWish = wishes[wishes.length - 1];
      const quote =
        latestWish?.text || GIFT_CONTENT.openingLetter.closing;
      const signature = latestWish?.signature || '';

      await exportKeepsakePostcard({
        treeImageDataUrl: dataUrl,
        theme: THEMES[themeId],
        quote,
        signature,
        footer: GIFT_CONTENT.postcardFooter,
      });
      showToast('已儲存冬夜紀念卡 (PNG)');
    } catch {
      showToast('紀念卡匯出失敗，請再試一次');
    } finally {
      setIsExportingPostcard(false);
    }
  };

  const handleOpenNextUnreadCard = () => {
    const unreadIdx = GIFT_CONTENT.hangingCards.findIndex(
      (c) => !readCardIds.includes(c.id)
    );
    openAuthorCardByIndex(unreadIdx === -1 ? 0 : unreadIdx);
  };

  return (
    <main className="app-shell">
      <div ref={canvasHostRef} className="webgl-canvas-host" />

      {stage !== 'tree' && (
        <OpeningOverlay
          stage={stage}
          onFirstTouch={handleFirstTouch}
          onEnterTree={handleEnterTree}
        />
      )}

      {stage === 'tree' && (
        <HudControls
          readCardIds={readCardIds}
          totalAuthorCards={GIFT_CONTENT.hangingCards.length}
          wishCount={wishes.length}
          isMusicOn={isMusicOn}
          themeId={themeId}
          isPureView={isPureView}
          isExportingPostcard={isExportingPostcard}
          allCardsRead={allCardsRead}
          onToggleMusic={handleToggleMusic}
          onCycleTheme={handleCycleTheme}
          onOpenLetter={() => setStage('letter')}
          onOpenWishDrawer={() => setIsWishDrawerOpen(true)}
          onTriggerFireworks={handleTriggerFireworks}
          onExportPostcard={handleExportPostcard}
          onTogglePureView={() => setIsPureView((v) => !v)}
          onOpenFinale={() => setIsFinaleOpen(true)}
          onOpenNextUnreadCard={handleOpenNextUnreadCard}
        />
      )}

      <CardModal
        item={activeModal}
        onClose={handleCloseModal}
        onNavigateAuthorCard={(dir) => {
          if (activeModal?.kind === 'author-card') {
            openAuthorCardByIndex(activeModal.index + dir);
          }
        }}
        onDeleteWish={handleDeleteWish}
      />

      <WishDrawer
        isOpen={isWishDrawerOpen}
        currentWishCount={wishes.length}
        onClose={() => setIsWishDrawerOpen(false)}
        onSubmit={handleAddWish}
      />

      <FinaleOverlay
        isOpen={isFinaleOpen}
        onClose={() => setIsFinaleOpen(false)}
      />

      {toast && (
        <div className="editorial-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </main>
  );
};

export default App;
