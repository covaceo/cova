// Permanent tombstone for installed clients. No request inspection or dependencies.
export default function passportRetired(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({ error: 'Passport has been retired.' });
}
