import { z } from 'zod';

export const OTHER_REQUIRED_MESSAGE = 'You chose Other. Please say what it is.';

/**
 * Shared Zod helper for EVERY choice list that includes an "OTHER" option (BR-14, 14_TECHNICAL_STANDARDS).
 * Enforces mandatory 3–200 char specify text whenever value === 'OTHER'.
 */
export function withOther<T extends [string, ...string[]]>(
  enumValues: T,
  choiceField = 'choice',
  otherField = 'otherText',
) {
  return z
    .object({
      [choiceField]: z.enum(enumValues),
      [otherField]: z.string().trim().max(200).optional().nullable(),
    })
    .superRefine((data, ctx) => {
      const choice = data[choiceField as keyof typeof data];
      const other = data[otherField as keyof typeof data] as string | null | undefined;
      if (choice === 'OTHER') {
        if (!other || other.trim().length < 3) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [otherField],
            message: OTHER_REQUIRED_MESSAGE,
            params: { appCode: 'OTHER_REQUIRED' },
          });
        }
      }
    });
}

export function formatChoiceWithOther(
  choice: string,
  otherText: string | null | undefined,
  labels?: Record<string, string>,
): string {
  if (choice === 'OTHER') {
    return otherText ? `Other: ${otherText.trim()}` : 'Other';
  }
  return labels?.[choice] ?? choice;
}
