// EXIF : date de prise de vue et position GPS lues dans un JPEG construit pour le test (Namur, 50°27'54"N 4°51'36"E).
import assert from 'assert/strict';
import { exif } from '../web/js/photos.js';
function jpeg() {
  const b = []; const u16 = n => b.push((n >> 8) & 255, n & 255); const u32 = n => b.push((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  const T = []; const t16 = n => T.push((n >> 8) & 255, n & 255); const t32 = n => T.push((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  // TIFF big-endian : IFD0 (2 entrées : ExifIFD, GPS) à 8 ; ExifIFD à 38 ; GPS à 68 ; données ensuite
  const date = 'Date:2026:11:20 14:35:10'.slice(5) + '\0'; // 20 octets
  T.push(0x4D, 0x4D); t16(42); t32(8);
  t16(2); t16(0x8769); t16(4); t32(1); t32(38); t16(0x8825); t16(4); t32(1); t32(56); t32(0);          // 8..37
  t16(1); t16(0x9003); t16(2); t32(date.length); t32(122); t32(0);                                       // 38..55
  t16(4); t16(1); t16(2); t32(2); T.push(78, 0, 0, 0); t16(2); t16(5); t32(3); t32(142); t16(3); t16(2); t32(2); T.push(69, 0, 0, 0); t16(4); t16(5); t32(3); t32(166); t32(0); // 56..109
  while (T.length < 122) T.push(0); for (const c of date) T.push(c.charCodeAt(0));
  while (T.length < 142) T.push(0); for (const [n, d] of [[50, 1], [27, 1], [54, 1], [4, 1], [51, 1], [36, 1]]) { t32(n); t32(d); }
  u16(0xFFD8); u16(0xFFE1); u16(T.length + 8); b.push(0x45, 0x78, 0x69, 0x66, 0, 0); b.push(...T); u16(0xFFD9);
  return new Uint8Array(b).buffer;
}
const e = exif(jpeg());
assert.equal(e.date, '2026-11-20T14:35'); assert.equal(e.lat, 50.465); assert.equal(e.lon, 4.86);
assert.deepEqual(exif(new Uint8Array([0x89, 0x50, 0x4E, 0x47]).buffer), {}, 'PNG : pas d’EXIF');
console.log('photos (EXIF) : tous les tests passent');
