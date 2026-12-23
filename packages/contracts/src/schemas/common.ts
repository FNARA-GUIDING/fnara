import { z } from 'zod';

/** No dots: ids are parts of translation keys. */
export const idSchema = z.string().regex(/^[\w-]{1,64}$/, 'Use 1 to 64 letters, digits, "-" or "_"');

/** Text that people see. Never blank. */
export const text = (max: number) => z.string().max(max).regex(/\S/, 'Must not be empty');

export const eventNameSchema = text(100);
export const dateTimeSchema = z.iso.datetime({ offset: true });
export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a color like #1a2b3c');
export const languageCodeSchema = z.string().max(35).regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i, 'Use a code like en or pt-BR');

/** No `@` before the path: `https://google.com@evil.example` opens evil.example. */
const HTTP = /^https?:\/\/[^\s\\/?#@]+(?:[/?#][^\s\\]*)?$/i;
const isHttpUrl = (value: string) => HTTP.test(value) && z.url().safeParse(value).success;

export const httpUrlSchema = z.string().max(2000).refine(isHttpUrl, 'Use an http(s) address without a user name');

/** One leading slash only: `//host` is another site. */
const PATH = /^\/(?![/\\])[^\s\\]*$/;
const MAILTO = /^mailto:[^\s@,?]+@[^\s@,?]+(?:,[^\s@,?]+@[^\s@,?]+)*(?:\?\S*)?$/i;
const TEL = /^tel:\+?[().-]*\d[\d().-]*(?:;ext=\d+)?$/i;

export const linkUrlSchema = z
  .string()
  .max(2000)
  .refine(
    (value) => isHttpUrl(value) || [MAILTO, TEL, PATH].some((pattern) => pattern.test(value)),
    'Use an http(s) address without a user name, mailto:, tel: or a path like /billing',
  );

/** Zod drops a `__proto__` key without an error, so it is refused before Zod reads the record. */
export const recordOf = <K extends z.ZodType<string, string>, V extends z.ZodType>(key: K, value: V) =>
  z.preprocess((input, ctx) => {
    if (typeof input === 'object' && input !== null && Object.hasOwn(input, '__proto__')) {
      ctx.addIssue({ code: 'custom', message: 'The name "__proto__" is not allowed' });
    }
    return input;
  }, z.record(key, value));

/** A list whose entries have different ids. */
export const listOf = <T extends z.ZodType<{ id: string }>>(item: T, min: number, max: number) =>
  z
    .array(item)
    .min(min)
    .max(max)
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, 'Ids must be unique');
