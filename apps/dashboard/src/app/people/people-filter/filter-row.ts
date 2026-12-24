import type { AttributeDefinition, PersonRule } from '@fnara/contracts';
import { personRuleSchema } from '@fnara/contracts/schemas';

type Op = PersonRule['op'];
type AttributeType = AttributeDefinition['type'];

/** A rule while somebody writes it. */
export interface FilterRow {
  trait: string;
  op: Op;
  value: string;
}

const SET: [Op, string][] = [
  ['is_set', 'is set'],
  ['is_not_set', 'is not set'],
];
const EQUAL: [Op, string][] = [
  ['is', 'is'],
  ['is_not', 'is not'],
];

/** What makes sense for each type. The first one is where a row starts. */
export const OPS: Record<AttributeType, [Op, string][]> = {
  text: [...EQUAL, ['contains', 'contains'], ...SET],
  number: [...EQUAL, ['greater_than', 'is more than'], ['less_than', 'is less than'], ...SET],
  date: [['greater_than', 'is after'], ['less_than', 'is before'], ...SET],
  boolean: [...EQUAL, ...SET],
};

export const needsValue = (op: Op): boolean => op !== 'is_set' && op !== 'is_not_set';

export const startRow = ({ name, type }: AttributeDefinition): FilterRow => ({ trait: name, op: OPS[type][0]![0], value: type === 'boolean' ? 'true' : '' });

export const toRow = (rule: PersonRule): FilterRow => ({ trait: rule.trait, op: rule.op, value: 'value' in rule ? String(rule.value) : '' });

/** Undefined when the value is missing or wrong. */
export function toRule({ trait, op, value }: FilterRow, type: AttributeType): PersonRule | undefined {
  if (!needsValue(op)) return personRuleSchema.safeParse({ trait, op }).data;
  const text = value.trim();
  if (!text) return undefined;
  const typed = type === 'number' ? Number(text) : type === 'boolean' ? text === 'true' : text;
  return personRuleSchema.safeParse({ trait, op, value: typed }).data;
}
