/**
 * ============================================================================
 *  《星夜寄語》專屬文案設定檔（所有你想對她說的話與署名都在這裡修改）
 *  改完後存檔，用 GitHub Desktop Commit -> Push，約 1 分鐘即可同步更新網頁。
 * ============================================================================
 */

export interface HangingCardItem {
  id: string;
  number: string; // 顯示編號，例如 "01"
  title: string; // 卡片標題
  subtitle: string; // 英文或日期副標（營造畫冊排版感）
  body: string[]; // 內文段落（每一個字串是一段）
  signOff?: string; // 選填短落款
}

export interface GiftContent {
  siteTitle: string;
  yearLabel: string;
  /** 開頭觸控畫面上的引導提示 */
  touchPromptTitle: string;
  touchPromptHint: string;
  /** 第一幕：觸控螢幕後直接顯示的第一份祝福 */
  openingLetter: {
    eyebrow: string;
    salutation: string;
    paragraphs: string[];
    /** 信件左下角選填署名（留空 '' 則隱藏，維持簡潔留白） */
    senderName: string;
    /** 信件右下角署名／結語（顯示於日期上方） */
    closing: string;
    dateLabel: string;
    enterTreeButton: string;
  };
  /** 掛在聖誕樹上的文字卡片（建議 4～6 張，黃金角螺旋自動均勻分布） */
  hangingCards: HangingCardItem[];
  /** 當她把樹上所有卡片都讀完時，解鎖的隱藏壓軸悄悄話 */
  finaleWhisper: {
    eyebrow: string;
    title: string;
    message: string;
    signOff: string;
  };
  /** 尚未掛上心願時，匯出紀念明信片的預設祝福句 */
  postcardDefaultQuote: string;
  /** 紀念明信片匯出時的底部落款 */
  postcardFooter: string;
}

export const GIFT_CONTENT: GiftContent = {
  siteTitle: 'Winter Starlight',
  yearLabel: 'DEC. 25, 2026',

  touchPromptTitle: 'Winter Starlight',
  touchPromptHint: '輕觸螢幕，拆開這份冬夜祝福',

  openingLetter: {
    eyebrow: 'A WINTER NOTE · 2026',
    salutation: 'Merry Christmas,',
    paragraphs: [
      '十二月的空氣慢慢冷了下來，想在這個特別的冬夜裡，替妳點亮一棵只屬於妳的聖誕樹。',
      '平常的妳總是在替世界打磨光影、比例與色彩，今晚換我把這片安靜的星光交給妳——不必趕進度，也不必思考任何構圖，只要慢慢看、慢慢收下就好。',
      '樹梢上還掛了幾張寫給妳的小卡片，每一顆微微發亮的光點裡，都藏著一句我想對妳說的話。',
    ],
    senderName: '',
    closing: '青衫',
    dateLabel: '2026.12.25',
    enterTreeButton: '點亮這棵聖誕樹',
  },

  hangingCards: [
    {
      id: 'card-01',
      number: '01',
      title: '給眼裡有光的妳',
      subtitle: 'LIGHT & DETAIL',
      body: [
        '很喜歡看妳談起喜歡的作品時，眼神會不自覺亮起來的樣子。',
        '那些別人容易忽略的微小細節、色溫與留白，在妳手裡總能變成讓人停下腳步的風景。願妳一直保有這份對美的敏銳，同時也被世界溫柔對待。',
      ],
    },
    {
      id: 'card-02',
      number: '02',
      title: '冬夜裡的一點暖意',
      subtitle: 'WARMTH IN DECEMBER',
      body: [
        '天氣轉冷的時候，希望妳記得把圍巾圍好，熱飲要趁熱喝，熬夜畫圖也別忘了偶爾抬頭看看窗外的夜色。',
        '如果偶爾覺得疲憊，隨時都可以回到這棵樹下待一會兒，這裡永遠替妳留著一盞不刺眼的暖光。',
      ],
    },
    {
      id: 'card-03',
      number: '03',
      title: '關於今年的感謝',
      subtitle: 'QUIET GRATITUDE',
      body: [
        '謝謝今年出現在我生活裡的每一個片段——無論是輕鬆的閒聊、偶爾的默契，還是那些看似平凡卻讓人心情變好的瞬間。',
        '因為有妳，這一年回頭看的時候，多了一層特別柔和的濾鏡。',
      ],
    },
    {
      id: 'card-04',
      number: '04',
      title: '留給明年的期待',
      subtitle: 'NEXT CHAPTER · 2027',
      body: [
        '新的一年即將開始，願妳所有的靈感都不必勉強就能自然流淌，所有用心投入的作品都能遇到真正懂它的人。',
        '也希望往後還有很多個季節，能一起分享好看的展覽、好聽的歌，和剛剛好溫度的夜晚。',
      ],
    },
    {
      id: 'card-05',
      number: '05',
      title: '最後一顆星的祝福',
      subtitle: 'MERRY CHRISTMAS',
      body: [
        '聖誕快樂。願今晚落下的每一片雪與每一點星光，都替妳把煩惱輕輕蓋住，只留下最純粹的開心與自在。',
        '如果妳現在剛好有什麼心願，不妨也寫下來，親手掛在這棵樹的樹梢上吧。',
      ],
      signOff: '— 青衫 · 2026 聖誕夜',
    },
  ],

  finaleWhisper: {
    eyebrow: 'ALL STARS LIT · 隱藏祝福已點亮',
    title: '謝謝妳把每一張卡片都讀完了',
    message:
      '這棵樹上的每一點微光，都是為妳而亮的。願妳的 2026 聖誕夜與往後的每一天，都像此刻一樣溫柔發光。',
    signOff: 'Merry Christmas, always.',
  },

  postcardDefaultQuote: '願妳的冬夜始終溫暖、明亮',
  postcardFooter: 'WINTER STARLIGHT · 2026.12.25',
};
