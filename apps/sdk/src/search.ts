/** What can be found. */
export interface Entry<T> {
  item: T;
  title: string;
  summary?: string | undefined;
  /** Every word in the content, with spaces between. */
  words?: string | undefined;
}

/** More words than this say nothing new, and cost time. */
const MAX_WORDS = 8;

/** Without accents and capitals. */
const wordsIn = (text: string): string[] =>
  text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Chinese and Japanese have no spaces, so there a word is found anywhere. Elsewhere a short one would be in everything. */
const isFoundInside = (asked: string) => asked.length > 2 || /[\u3040-\u30ff\u3400-\u9fff]/.test(asked);

function exact(asked: string, word: string): number {
  if (word === asked) return 4;
  if (word.startsWith(asked)) return 3;
  return isFoundInside(asked) && word.includes(asked) ? 2 : 0;
}

/** One typing mistake, or two in a long word. The word may go on after it: people search while they type. */
function almost(asked: string, word: string): number {
  const most = asked.length < 4 ? 0 : asked.length < 8 ? 1 : 2;
  if (!most || word.length < asked.length - most) return 0;
  const end = Math.min(word.length, asked.length + most);
  let before: number[] = [];
  let last = Array.from({ length: end + 1 }, (_, i) => i);
  for (let i = 1; i <= asked.length; i++) {
    const row = [i];
    for (let j = 1; j <= end; j++) {
      const isSame = asked[i - 1] === word[j - 1];
      row[j] = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (isSame ? 0 : 1));
      // Two letters the wrong way round.
      if (i > 1 && j > 1 && asked[i - 1] === word[j - 2] && asked[i - 2] === word[j - 1]) row[j] = Math.min(row[j]!, before[j - 2]! + 1);
    }
    if (Math.min(...row) > most) return 0;
    before = last;
    last = row;
  }
  return Math.min(...last) <= most ? 1 : 0;
}

/** What a match is worth in the title, the summary and the content. */
const WORTH = [12, 4, 1];

export function createSearch<T>(entries: Entry<T>[]): (text: string) => T[] {
  /** Every word once, with the entries it is in and its worth there. Thousands of articles share most of their words. */
  const places = new Map<string, Map<number, number>>();
  entries.forEach(({ title, summary = '', words = '' }, i) => {
    [title, summary, words].forEach((text, part) => {
      for (const word of wordsIn(text)) {
        let at = places.get(word);
        if (!at) places.set(word, (at = new Map<number, number>()));
        // The best place comes first.
        if (!at.has(i)) at.set(i, WORTH[part]!);
      }
    });
  });

  /** By entry: how well it has this word. */
  function rate(asked: string, compare: typeof exact): Map<number, number> {
    const scores = new Map<number, number>();
    for (const [word, at] of places) {
      const match = compare(asked, word);
      if (match) for (const [i, worth] of at) scores.set(i, Math.max(scores.get(i) ?? 0, match * worth));
    }
    return scores;
  }

  /** Best first. Those with the most of the words that were asked for, and at least half of them. */
  return (text) => {
    const asked = [...new Set(wordsIn(text))].slice(0, MAX_WORDS);
    const found = entries.map(({ item }) => ({ item, words: 0, score: 0 }));
    for (const word of asked) {
      let scores = rate(word, exact);
      // Only for a word that is nowhere: a good match must not drown in what only looks like it.
      if (!scores.size) scores = rate(word, almost);
      for (const [i, score] of scores) {
        found[i]!.words++;
        found[i]!.score += score;
      }
    }
    const most = Math.max(...found.map(({ words }) => words), 0);
    if (!most || most < asked.length / 2) return [];
    return found.filter(({ words }) => words === most).sort((a, b) => b.score - a.score).map(({ item }) => item);
  };
}
