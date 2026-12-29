/**
 * @fileoverview Shared park and visitor center address and phone normalization.
 * @module services/nps/contact
 */
import { emptyToNull } from './values.js';

export interface AddressRaw {
  city?: string;
  line1?: string;
  line2?: string;
  line3?: string;
  postalCode?: string;
  stateCode?: string;
  type?: string;
}

export interface PhoneRaw {
  extension?: string;
  phoneNumber?: string;
  type?: string;
}

/** Preserve postal codes and all published street lines in order. */
export function address(a: AddressRaw) {
  return {
    type: emptyToNull(a.type),
    lines: [a.line1, a.line2, a.line3].map(emptyToNull).filter((line) => line !== null),
    city: emptyToNull(a.city),
    stateCode: emptyToNull(a.stateCode),
    postalCode: emptyToNull(a.postalCode),
  };
}

/** Extensions are dialed as written, including leading zeroes. */
export function phone(n: PhoneRaw) {
  return {
    phoneNumber: n.phoneNumber ?? '',
    type: n.type ?? '',
    extension: emptyToNull(n.extension),
  };
}
