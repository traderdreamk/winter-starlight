export interface UserWish {
  id: string;
  text: string;
  signature: string;
  createdAt: string;
}

const READ_CARDS_KEY = 'ws_2026_read_cards_v1';
const USER_WISHES_KEY = 'ws_2026_user_wishes_v1';
export const MAX_USER_WISHES = 12;

export function loadReadCardIds(): string[] {
  try {
    const raw = window.localStorage.getItem(READ_CARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function saveReadCardIds(ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids));
    window.localStorage.setItem(READ_CARDS_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}

export function loadUserWishes(): UserWish[] {
  try {
    const raw = window.localStorage.getItem(USER_WISHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is UserWish =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.id === 'string' &&
          typeof item.text === 'string' &&
          typeof item.signature === 'string' &&
          typeof item.createdAt === 'string'
      )
      .slice(0, MAX_USER_WISHES);
  } catch {
    return [];
  }
}

export function saveUserWishes(wishes: UserWish[]): void {
  try {
    window.localStorage.setItem(
      USER_WISHES_KEY,
      JSON.stringify(wishes.slice(0, MAX_USER_WISHES))
    );
  } catch {
    // Ignore storage restrictions gracefully
  }
}
