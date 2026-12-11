#!/usr/bin/env node
// Separate envelope for the authorized Xiaohei model ZIP. Never used by the browser.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const magic = Buffer.from('XIAOHEI-ART\x01', 'ascii');
const MAX_ZIP = 24 * 1024 * 1024;
const start = magic.length + 12;

function bounded(file, max) {
  const s = lstatSync(file);
  if (!s.isFile() || s.size === 0 || s.size > max) throw new Error('Not a regular file of the expected size.');
  return readFileSync(file);
}
function encrypt(zip, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, {authTagLength:16});
  cipher.setAAD(magic);
  return Buffer.concat([magic, nonce, cipher.update(zip), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(bundle, key) {
  if (bundle.length <= start + 16 || !bundle.subarray(0,magic.length).equals(magic)) throw new Error('Invalid Xiaohei envelope.');
  const decipher = createDecipheriv('aes-256-gcm', key, bundle.subarray(magic.length,start), {authTagLength:16});
  decipher.setAAD(magic);
  decipher.setAuthTag(bundle.subarray(-16));
  const zip = Buffer.concat([decipher.update(bundle.subarray(start,-16)), decipher.final()]);
  if (!zip.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]))) throw new Error('Unexpected payload.');
  return zip;
}
function outsideCheckout(file) {
  const repo = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  const resolved = path.resolve(file);
  const dest = path.join(realpathSync(path.dirname(resolved)),path.basename(resolved));
  const relative = path.relative(repo,dest);
  if (!relative || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..'+path.sep)) {
    throw new Error('Plaintext output must be outside this checkout.');
  }
  return dest;
}
function main([command,bundleFile,zipFile,...extra]) {
  if (!['seal','verify','open'].includes(command) || !bundleFile || !zipFile || extra.length) {
    throw new Error('Usage: supply a 256-bit hex key over stdin; node bundle.mjs seal|verify|open BUNDLE ZIP');
  }
  const keyText = readFileSync(0,'ascii').trim();
  if (!/^[0-9a-f]{64}$/i.test(keyText)) throw new Error('Expected a 256-bit hexadecimal key on stdin.');
  const key = Buffer.from(keyText,'hex');
  try {
    if (command === 'seal') {
      const zip = bounded(zipFile,MAX_ZIP);
      try { writeFileSync(bundleFile,encrypt(zip,key),{flag:'wx',mode:0o600}); }
      finally { zip.fill(0); }
    } else {
      const zip = decrypt(bounded(bundleFile,MAX_ZIP+start+16),key);
      try {
        if (command === 'verify') {
          const source = bounded(zipFile,MAX_ZIP);
          try { if (!zip.equals(source)) throw new Error('ZIP bytes differ.'); }
          finally { source.fill(0); }
        } else {
          writeFileSync(outsideCheckout(zipFile),zip,{flag:'wx',mode:0o600});
        }
      } finally { zip.fill(0); }
    }
    console.log('Xiaohei artwork: '+command+' OK');
  } finally { key.fill(0); }
}
try { main(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
