import { normalizeDialablePhone } from './scamRules';
import type { TrustedContact } from '../types/safeai';

export interface SosCallableOption {
  id: string;
  label: string;
  phone: string;
  source: 'sos1' | 'sos2' | 'trusted';
}

export function isLikelyCallableTrustedPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /[@/]/.test(trimmed) || /\.[a-z]{2,}$/i.test(trimmed)) {
    return false;
  }
  const dialable = normalizeDialablePhone(trimmed);
  return /^(\+?84|0)\d{8,10}$/.test(dialable);
}

export function collectCallableSosOptions(
  sosNumbers: [string, string],
  trustedContacts: TrustedContact[] = []
): SosCallableOption[] {
  const options: SosCallableOption[] = [];
  const seen = new Map<string, number>();

  const trustedPhoneNames = new Map<string, string>();
  for (const contact of trustedContacts) {
    if (contact.kind !== 'trusted' || !contact.identifier) continue;
    if (!isLikelyCallableTrustedPhone(contact.identifier)) continue;
    const phone = normalizeDialablePhone(contact.identifier);
    if (phone && !trustedPhoneNames.has(phone)) {
      trustedPhoneNames.set(phone, contact.label.trim());
    }
  }

  const addSosSlot = (raw: string, baseLabel: string, source: 'sos1' | 'sos2') => {
    const phone = normalizeDialablePhone(raw);
    if (phone.length < 3) return;
    if (seen.has(phone)) return;
    const matchedName = trustedPhoneNames.get(phone);
    const label = matchedName ? `${baseLabel} · ${matchedName}` : baseLabel;
    seen.set(phone, options.length);
    options.push({
      id: `${source}-${phone}`,
      label,
      phone,
      source,
    });
  };

  addSosSlot(sosNumbers[0] ?? '', 'Người thân 1', 'sos1');
  addSosSlot(sosNumbers[1] ?? '', 'Người thân 2', 'sos2');

  for (const contact of trustedContacts) {
    if (contact.kind !== 'trusted' || !contact.identifier) continue;
    if (!isLikelyCallableTrustedPhone(contact.identifier)) continue;
    const phone = normalizeDialablePhone(contact.identifier);
    if (!phone || seen.has(phone)) continue;
    seen.set(phone, options.length);
    options.push({
      id: `trusted-${contact.id}`,
      label: contact.label.trim() || 'Người thân đáng tin',
      phone,
      source: 'trusted',
    });
  }

  return options;
}

export function resolveSelectedSosOption(
  options: SosCallableOption[],
  preferredPhone: string
): SosCallableOption | null {
  if (options.length === 0) return null;
  const normalizedPreferred = normalizeDialablePhone(preferredPhone);
  if (normalizedPreferred) {
    const matched = options.find((opt) => opt.phone === normalizedPreferred);
    if (matched) return matched;
  }
  return options[0];
}

export function buildZaloChatUrl(phone: string): string {
  const normalized = normalizeDialablePhone(phone);
  if (normalized.length >= 8) {
    return `https://zalo.me/${normalized}`;
  }
  return 'https://zalo.me';
}

export function buildSmsHref(phone: string, body: string): string {
  const normalized = normalizeDialablePhone(phone);
  return `sms:${normalized}?body=${encodeURIComponent(body)}`;
}
