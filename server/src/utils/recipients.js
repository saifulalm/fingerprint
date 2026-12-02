// Klasifikasi penerima laporan: email vs nomor WhatsApp.
//
// Satu kolom "Penerima" boleh berisi campuran email dan nomor telepon.
// Nomor dinormalisasi ke format internasional (62…) karena OpenWA memakai
// chatId `<nomor>@c.us`, dan nomor lokal 08… tidak dikenali gateway.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "0812-3456 789" / "+62 812 3456 789" → "628123456789" (null bila tidak valid) */
export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (!/^\d{8,15}$/.test(digits)) return null;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

/** Satu entri → { type: 'email'|'phone'|'invalid', value } */
export function classifyRecipient(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (value.includes('@')) {
    return EMAIL_RE.test(value)
      ? { type: 'email', value: value.toLowerCase() }
      : { type: 'invalid', value };
  }
  const phone = normalizePhone(value);
  return phone ? { type: 'phone', value: phone } : { type: 'invalid', value };
}

/**
 * Pisahkan daftar penerima (array atau string koma) menjadi tiga kelompok.
 * Duplikat antar-kelompok dibuang; urutan kemunculan dipertahankan.
 */
export function splitRecipients(input) {
  const entries = (Array.isArray(input) ? input : String(input ?? '').split(','))
    .map((r) => String(r ?? '').trim())
    .filter(Boolean);

  const emails = [];
  const phones = [];
  const invalid = [];
  const seen = new Set();

  for (const entry of entries) {
    const item = classifyRecipient(entry);
    if (!item) continue;
    if (item.type === 'invalid') {
      invalid.push(item.value);
      continue;
    }
    const key = `${item.type}:${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (item.type === 'email' ? emails : phones).push(item.value);
  }

  const rawCount = entries.length;
  const validCount = emails.length + phones.length;
  return {
    emails,
    phones,
    invalid,
    rawCount,
    duplicateCount: Math.max(0, entries.length - invalid.length - validCount),
  };
}
