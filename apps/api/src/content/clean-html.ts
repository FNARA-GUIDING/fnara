import { httpUrlSchema, linkUrlSchema } from '@fnara/contracts/schemas';
import sanitizeHtml from 'sanitize-html';

const isLink = (value: string) => linkUrlSchema.safeParse(value).success;
const isPicture = (value: string) => httpUrlSchema.safeParse(value).success;
/** The attribute alone, if it is a good one. */
function when(isGood: (value: string) => boolean, name: string, attribs: sanitizeHtml.Attributes): sanitizeHtml.Attributes {
  const value = attribs[name]?.trim() ?? '';
  return isGood(value) ? { [name]: value } : {};
}

const TONES = ['info', 'tip', 'warning'];

/** The list is part of the contract: `RichTextBlock`. */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'strong', 'em', 'u', 's', 'code', 'a', 'img', 'aside'],
  allowedAttributes: { a: ['href'], img: ['src', 'alt'], aside: ['data-tone'] },
  // What is inside these is code or data, never something to read.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript', 'noembed', 'noframes', 'iframe', 'object', 'template', 'svg', 'math', 'xmp', 'plaintext'],
  // Each level is walked again for every tag inside it.
  nestingLimit: 30,
  transformTags: {
    h1: 'h2',
    h5: 'h4',
    h6: 'h4',
    b: 'strong',
    i: 'em',
    strike: 's',
    del: 's',
    a: (tagName, attribs) => ({ tagName, attribs: when(isLink, 'href', attribs) }),
    aside: (tagName, attribs) => ({ tagName, attribs: { 'data-tone': TONES.includes(attribs['data-tone']!) ? attribs['data-tone']! : 'info' } }),
    img: (tagName, attribs) => ({ tagName, attribs: { ...when(isPicture, 'src', attribs), alt: attribs['alt'] ?? '' } }),
  },
  exclusiveFilter: ({ tag, attribs }) => tag === 'img' && !attribs['src'],
};

/** What may go into a customer's page. Everything else is taken out: scripts, styles, embedded pages, and addresses that run code. */
export const cleanHtml = (html: string): string => sanitizeHtml(html, OPTIONS);

const INLINE = /<\/?(?:strong|em|u|s|code|a)(?: [^<>]*)?>/g;
const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };

/** The words to read in HTML that is clean. */
export const textOf = (html: string): string =>
  html.replace(INLINE, '').replace(/<[^<>]*>/g, ' ').replace(/&(?:lt|gt|quot|amp);/g, (entity) => ENTITIES[entity]!);
