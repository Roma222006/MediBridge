const CHAR_MAP = {
  a: 'ȧ', A: 'Ȧ', b: 'ƀ', B: 'Ɓ', c: 'ƈ', C: 'Ƈ', d: 'ḓ', D: 'Ḓ',
  e: 'ḗ', E: 'Ḗ', f: 'ƒ', F: 'Ƒ', g: 'ɠ', G: 'Ɠ', h: 'ħ', H: 'Ħ',
  i: 'ī', I: 'Ī', j: 'ĵ', J: 'Ĵ', k: 'ķ', K: 'Ķ', l: 'ŀ', L: 'Ŀ',
  m: 'ḿ', M: 'Ḿ', n: 'ƞ', N: 'Ƞ', o: 'ǿ', O: 'Ǿ', p: 'ƥ', P: 'Ƥ',
  q: 'ɋ', Q: 'Ɋ', r: 'ř', R: 'Ř', s: 'ş', S: 'Ş', t: 'ŧ', T: 'Ŧ',
  u: 'ŭ', U: 'Ŭ', v: 'ṽ', V: 'Ṽ', w: 'ẇ', W: 'Ẇ', x: 'ẋ', X: 'Ẋ',
  y: 'ẏ', Y: 'Ẏ', z: 'ž', Z: 'Ž'
};

const PRESERVE_TOKENS = /\b(MediBridge|ICU|MRI|CT|OPD|ECG|SpO2|108|112|ABHA|ABDM|DPDP|WebRTC|PDF|CSV|API|OTP|PM-JAY|CMCHIS)\b/g;

export function toPseudoString(input) {
  if (typeof input !== 'string' || !input.trim()) return input;

  // Extract {{interpolation}} placeholders and acronyms cleanly
  const placeholders = [];
  const tokenized = input
    .replace(/\{\{\s*[\w.-]+\s*\}\}/g, (match) => {
      placeholders.push(match);
      return `__PH_${placeholders.length - 1}__`;
    })
    .replace(PRESERVE_TOKENS, (match) => {
      placeholders.push(match);
      return `__PH_${placeholders.length - 1}__`;
    });

  let transformed = '';
  for (let i = 0; i < tokenized.length; i++) {
    if (tokenized.startsWith('__PH_', i)) {
      const end = tokenized.indexOf('__', i + 5);
      if (end !== -1) {
        const idx = Number(tokenized.slice(i + 5, end));
        transformed += placeholders[idx] ?? '';
        i = end + 1;
        continue;
      }
    }
    const ch = tokenized[i];
    transformed += CHAR_MAP[ch] || ch;
  }

  // Expand by ~40% to surface layout/truncation overflow early
  const padLen = Math.max(2, Math.ceil(input.length * 0.4));
  const pad = '·'.repeat(Math.min(padLen, 16));
  return `[${transformed} ${pad}]`;
}

export function buildPseudoResource(node) {
  if (typeof node === 'string') {
    return toPseudoString(node);
  }
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = buildPseudoResource(v);
    }
    return out;
  }
  return node;
}
