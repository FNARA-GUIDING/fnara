import type { UpdateReaction } from '@fnara/contracts';

interface Words {
  all: string;
  older: string;
  none: string;
  language: string;
  feed: string;
  gone: string;
  goneUpdate: string;
  failed: string;
  again: string;
  loading: string;
  video: string;
  opinion: string;
  thanks: string;
  notSaved: string;
  reactions: Record<UpdateReaction, string>;
}

/** The words around the updates, in the languages that the SDK has them in too. */
const WORDS: Record<string, Words> = {
  en: {
    all: 'All updates',
    older: 'Show older updates',
    none: 'Nothing here yet.',
    language: 'Language',
    feed: 'RSS feed',
    gone: 'This page does not exist, or it is turned off.',
    goneUpdate: 'This update does not exist. It may have been taken off the page.',
    failed: 'This could not be loaded. Check your connection.',
    again: 'Try again',
    loading: 'Loading',
    video: 'Video',
    opinion: 'What do you think?',
    thanks: 'Thank you.',
    notSaved: 'That did not work. Try again.',
    reactions: { love: 'Love it', neutral: 'It is okay', sad: 'Not for me' },
  },
  ar: {
    all: 'كل التحديثات',
    older: 'عرض تحديثات أقدم',
    none: 'لا شيء هنا بعد.',
    language: 'اللغة',
    feed: 'خلاصة RSS',
    gone: 'هذه الصفحة غير موجودة أو تم إيقافها.',
    goneUpdate: 'هذا التحديث غير موجود. ربما أزيل من الصفحة.',
    failed: 'تعذر التحميل. تحقق من اتصالك.',
    again: 'أعد المحاولة',
    loading: 'جارٍ التحميل',
    video: 'فيديو',
    opinion: 'ما رأيك؟',
    thanks: 'شكرًا لك.',
    notSaved: 'لم ينجح ذلك. أعد المحاولة.',
    reactions: { love: 'أعجبني كثيرًا', neutral: 'لا بأس به', sad: 'لم يعجبني' },
  },
  fr: {
    all: 'Toutes les nouveautés',
    older: 'Afficher les plus anciennes',
    none: 'Rien pour le moment.',
    language: 'Langue',
    feed: 'Flux RSS',
    gone: 'Cette page n’existe pas ou elle est désactivée.',
    goneUpdate: 'Cette nouveauté n’existe pas. Elle a peut-être été retirée.',
    failed: 'Le chargement a échoué. Vérifiez votre connexion.',
    again: 'Réessayer',
    loading: 'Chargement',
    video: 'Vidéo',
    opinion: 'Qu’en pensez-vous ?',
    thanks: 'Merci.',
    notSaved: 'Cela n’a pas fonctionné. Réessayez.',
    reactions: { love: 'J’adore', neutral: 'Ça va', sad: 'Pas pour moi' },
  },
};

const base = (code: string) => code.toLowerCase().split('-')[0]!;

/** English for a language that is not here. `code` is the one of the words, for `lang`. */
export function wordsFor(code: string): Words & { code: string; dir: 'ltr' | 'rtl' } {
  const known = WORDS[base(code)] ? base(code) : 'en';
  return { ...WORDS[known]!, code: known, dir: known === 'ar' ? 'rtl' : 'ltr' };
}
