// Long random strings that let somebody in, and the hash we keep instead of them.
export const randomToken = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const hashOf = async (token: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('');

/** A six-digit code, evenly spread. */
export const sixDigits = () => {
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= 4_294_000_000); // drop the uneven tail
  return String(a[0] % 1_000_000).padStart(6, '0');
};
