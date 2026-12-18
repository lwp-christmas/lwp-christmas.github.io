const encoder = new TextEncoder()

function decode(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0))
}

export async function deriveKey({ salt, iterations }, pin, usage) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: decode(salt), iterations, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, [usage]
  )
}

export async function unlock(vault, pin) {
  const key = await deriveKey(vault, pin, 'decrypt')
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(vault.iv) }, key, decode(vault.ciphertext)
    )
    return JSON.parse(new TextDecoder().decode(plaintext))
  } catch (error) {
    if (error.name === 'OperationError') return null
    throw error
  }
}
