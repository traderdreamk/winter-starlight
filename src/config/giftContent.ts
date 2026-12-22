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
      '年末忙了一整年，趁著聖誕節，做了這棵小樹送給妳。',
      '今晚什麼都不用多想，聽聽音樂，隨意轉轉看就好。',
      '樹上掛了五張小卡片，都是這段時間想對妳說的話，有空的時候一張張慢慢打開吧。',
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
      title: '有光',
      subtitle: 'LIGHT',
      body: [
        '很喜歡聽妳談起人生經驗時，分享世界與感悟的樣子。',
        '那些別人容易忽略的微小細節、色溫與留白，在妳手裡總能變成讓人停下腳步的風景。願妳一直保有這份對美的敏銳，同時也被世界溫柔對待。',
      ],
    },
    {
      id: 'card-02',
      number: '02',
      title: '安暖',
      subtitle: 'WARMTH',
      body: [
        '天氣轉冷的時候，記得穿暖一點。熬夜工作也別撐太晚，該歇就歇，適時讓自己喘口氣。',
        '我對妳的願望其實很平凡，還是那幾句最實在的話——吃飽、穿暖、開車注意安全，晚上能睡個安穩的好覺。',
      ],
    },
    {
      id: 'card-03',
      number: '03',
      title: '拾歲',
      subtitle: 'MEMORY',
      body: [
        '謝謝今年出現在我生活裡的每一個片段——無論是輕鬆的閒聊、偶爾的默契，還是那些看似平凡卻讓人心情變好的瞬間。',
        '因為有妳，這一年回頭看的時候，充滿了回憶與幸福。',
      ],
    },
    {
      id: 'card-04',
      number: '04',
      title: '新序',
      subtitle: 'HORIZON',
      body: [
        '新的一年即將開始，願妳所有的靈感都不必勉強就能自然流淌，所有用心投入的作品都能遇到真正懂它的人。',
        '也希望往後還有很多個季節，能一起分享好看的展覽、好聽的歌，和剛剛好溫度的夜晚。',
      ],
    },
    {
      id: 'card-05',
      number: '05',
      title: '相逢',
      subtitle: 'ENCOUNTER',
      body: [
        '聖誕快樂。願今晚落下的每一片雪與每一點星光，都替妳把煩惱輕輕蓋住，只留下最純粹的開心與自在。',
        '相逢本是人海裡難得的際遇，有幸一程，便已是命運贈予的溫柔饋贈。',
        '感恩這份相逢，願我們都能珍藏曾經的赤誠，各自安穩，歲歲從容，與君共勉。',
      ],
      signOff: '— 青衫 · 2026 聖誕夜',
    },
  ],

  finaleWhisper: {
    eyebrow: 'ALL STARS LIT · 2026.12.25',
    title: '謝謝妳讀完每一張卡片',
    message:
      '這棵樹會一直在這裡亮著。願妳的這個冬天與往後的日子，都過得安穩、順心。',
    signOff: 'Merry Christmas, always.',
  },

  postcardDefaultQuote: '各自安穩，歲歲從容',
  postcardFooter: 'WINTER STARLIGHT · 2026.12.25',
};
