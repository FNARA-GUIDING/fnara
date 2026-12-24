/** Postgres stores neither NUL nor half an emoji, which a page makes when it cuts a text. One of them must not lose the whole request. */
export const cleanText = (text: string): string => text.replaceAll('\0', '').toWellFormed();
