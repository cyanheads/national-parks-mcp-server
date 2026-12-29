/**
 * @fileoverview Contact fields shared by park and visitor center tools.
 * @module mcp-server/tools/contact
 */
import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';

export const addresses = z.array(
  z
    .object({
      type: z.string().nullable().describe('Address type, such as Physical or Mailing.'),
      lines: z.array(z.string()).describe('Street lines in published order.'),
      city: z.string().nullable().describe('City or locality.'),
      stateCode: z.string().nullable().describe('State or territory code.'),
      postalCode: z.string().nullable().describe('Postal code as published.'),
    })
    .describe('One published address.'),
);

export const phoneNumbers = z
  .array(
    z
      .object({
        phoneNumber: z.string().describe('The number.'),
        type: z.string().describe('Type (e.g. "Voice", "Fax").'),
        extension: z.string().nullable().describe('Extension to dial, or null if absent.'),
      })
      .describe('A single phone contact.'),
  )
  .describe('Published phone numbers. May be empty.');

export function renderAddresses(lines: string[], items: z.infer<typeof addresses>) {
  for (const a of items) {
    const parts = [...a.lines, a.city, a.stateCode, a.postalCode].filter((part) => part !== null);
    lines.push(
      `**${escapeMarkdownInline(a.type ?? 'Unspecified')} address:** ${escapeMarkdownInline(parts.join(', '))}`,
    );
  }
}

export function renderPhones(lines: string[], items: z.infer<typeof phoneNumbers>) {
  const phones = items.map(
    (n) =>
      `${escapeMarkdownInline(n.phoneNumber)}${n.extension ? ` ext. ${escapeMarkdownInline(n.extension)}` : ''}${n.type ? ` (${escapeMarkdownInline(n.type)})` : ''}`,
  );
  if (phones.length) lines.push('', `**Phone:** ${phones.join(', ')}`);
}
