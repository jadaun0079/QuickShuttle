function normalizeBookingContact(contact) {
  if (contact == null) return undefined;
  if (typeof contact !== 'object' || Array.isArray(contact)) throw new Error('Invalid booking contact details.');
  if ((contact.email != null && typeof contact.email !== 'string')
    || (contact.phone != null && typeof contact.phone !== 'string')) {
    throw new Error('Booking email and phone must be text.');
  }
  const email = String(contact.email || '').trim();
  const rawPhone = String(contact.phone || '').trim();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('Enter a valid booking email address.');
  }
  if (rawPhone && (rawPhone.length > 24 || !/^\+?[\d ()-]+$/.test(rawPhone))) {
    throw new Error('Enter a valid booking mobile number.');
  }
  let phone = rawPhone.replace(/\D/g, '');
  if (phone.length === 12 && phone.startsWith('91')) phone = phone.slice(2);
  if (phone && !/^[6-9]\d{9}$/.test(phone)) throw new Error('Enter a valid 10-digit booking mobile number.');
  return email || phone ? { email, phone } : undefined;
}

module.exports = { normalizeBookingContact };
