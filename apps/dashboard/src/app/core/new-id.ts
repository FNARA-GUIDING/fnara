/**
 * For what a guide holds, such as steps and blocks. The id is saved and used in translation keys.
 * `crypto.randomUUID` is missing on http pages.
 */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
