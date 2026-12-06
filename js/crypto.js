const encoder = new TextEncoder();
const ENC_MAGIC = new Uint8Array([0x52, 0x4d, 0x48, 0x4b, 0x31]); // "RMHK1"

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function createId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateSalt() {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return toBase64(bytes);
}

export async function hashPin(pin, saltBase64) {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API tidak tersedia di origin ini. Jalankan lewat localhost atau HTTPS.');
  }
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltBase64),
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return toBase64(new Uint8Array(derived));
}

export async function verifyPin(pin, saltBase64, expectedHash) {
  const computed = await hashPin(pin, saltBase64);
  if (computed.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveAesKey(passphrase, saltBytes) {
  if (!window.crypto?.subtle) {
    throw new Error('Enkripsi AES-GCM membutuhkan localhost atau HTTPS.');
  }
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 120000,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// Binary layout: 5-byte magic ("RMHK1") + 16-byte salt + 12-byte IV + AES-GCM ciphertext.
export async function encryptBlob(blob, passphrase) {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Kata sandi enkripsi minimal 4 karakter.');
  }
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(salt);
  window.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt);
  const plainBuffer = await blob.arrayBuffer();
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBuffer
  );

  const cipherBytes = new Uint8Array(cipherBuffer);
  const packed = new Uint8Array(ENC_MAGIC.length + salt.length + iv.length + cipherBytes.length);
  packed.set(ENC_MAGIC, 0);
  packed.set(salt, ENC_MAGIC.length);
  packed.set(iv, ENC_MAGIC.length + salt.length);
  packed.set(cipherBytes, ENC_MAGIC.length + salt.length + iv.length);

  return new Blob([packed], { type: 'application/octet-stream' });
}

export async function decryptBlob(encryptedBlob, passphrase, originalMimeType = 'application/octet-stream') {
  const bytes = new Uint8Array(await encryptedBlob.arrayBuffer());
  const headerLen = ENC_MAGIC.length + 16 + 12;
  if (bytes.length <= headerLen) {
    throw new Error('Berkas terenkripsi tidak valid.');
  }
  for (let i = 0; i < ENC_MAGIC.length; i += 1) {
    if (bytes[i] !== ENC_MAGIC[i]) {
      throw new Error('Format enkripsi berkas tidak dikenali.');
    }
  }
  const salt = bytes.slice(ENC_MAGIC.length, ENC_MAGIC.length + 16);
  const iv = bytes.slice(ENC_MAGIC.length + 16, headerLen);
  const cipher = bytes.slice(headerLen);

  const key = await deriveAesKey(passphrase, salt);
  try {
    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipher
    );
    return new Blob([plainBuffer], { type: originalMimeType || 'application/octet-stream' });
  } catch {
    throw new Error('Kata sandi salah atau berkas rusak.');
  }
}

export function maskDocumentNumber(value) {
  if (!value) return '';
  const clean = String(value).trim();
  if (clean.length <= 4) return '••••';
  const visible = clean.slice(-4);
  const hiddenCount = Math.min(clean.length - 4, 10);
  return `${'•'.repeat(hiddenCount)} ${visible}`;
}
