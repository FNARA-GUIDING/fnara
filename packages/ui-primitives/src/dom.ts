/**
 * A property of a node as the DOM has it. On a form, a field named like the property hides it: `<input name="children">`.
 * Methods need no such care: call them from their prototype, as in `Element.prototype.matches.call(el, css)`.
 */
export function read<N extends Node, K extends keyof N & string>(node: N, key: K): N[K] {
  // Not `instanceof`, which misses the form of a frame.
  if (Object.prototype.toString.call(node) !== '[object HTMLFormElement]') return node[key];
  let proto = Object.getPrototypeOf(node) as object;
  while (proto && !Object.getOwnPropertyDescriptor(proto, key)) proto = Object.getPrototypeOf(proto) as object;
  // Not at all: a property that this browser does not have.
  return proto && (Object.getOwnPropertyDescriptor(proto, key)!.get!.call(node) as N[K]);
}

export const attribute = (el: Element, name: string): string | null => Element.prototype.getAttribute.call(el, name);

export const rootOf = (node: Node) => Node.prototype.getRootNode.call(node) as Document | ShadowRoot;
