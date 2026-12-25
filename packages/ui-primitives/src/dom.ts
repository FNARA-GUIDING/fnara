/**
 * A property of a node as the DOM has it. On a form, a field named like the property hides it: `<input name="children">`.
 * Methods need no such care: call them from their prototype, as in `Element.prototype.matches.call(el, css)`.
 */
export function read<N extends Node, K extends keyof N & string>(node: N, key: K): N[K] {
  // Such a field is an own property of its form, and the DOM's are not: every other node is answered at once.
  if (!Object.prototype.hasOwnProperty.call(node, key)) return node[key];
  // The getter of the DOM, past what is on the node itself: a field, or a property that a script of the site put there.
  let proto = Object.getPrototypeOf(node) as object | null;
  while (proto && !Object.getOwnPropertyDescriptor(proto, key)?.get) proto = Object.getPrototypeOf(proto) as object | null;
  // No getter: then the DOM has no such property here, and what is on the node is all there is.
  return (proto ? Object.getOwnPropertyDescriptor(proto, key)!.get!.call(node) : node[key]) as N[K];
}

export const attribute = (el: Element, name: string): string | null => Element.prototype.getAttribute.call(el, name);

export const rootOf = (node: Node) => Node.prototype.getRootNode.call(node) as Document | ShadowRoot;
