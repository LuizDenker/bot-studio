import { ruleInputSchema } from '@bothub/shared';
import type { RuleInput } from '@bothub/shared';
import { ValidationError } from './errors';

export {
  ruleInputSchema,
  triggerSchema,
  RULE_TYPES,
} from '@bothub/shared';
export type { RuleInput, RuleType } from '@bothub/shared';

export function parseRuleInput(input: unknown): RuleInput {
  const result = ruleInputSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'raiz'}: ${issue.message}`)
      .join('; ');
    throw new ValidationError(`Regra inválida (${details})`);
  }
  return result.data;
}

export function splitRuleInput(input: RuleInput): {
  type: string;
  trigger: RuleInput['trigger'];
  config: Record<string, unknown>;
} {
  return {
    type: input.type,
    trigger: input.trigger,
    config: input.params as Record<string, unknown>,
  };
}
