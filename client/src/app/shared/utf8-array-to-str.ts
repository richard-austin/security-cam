export function Utf8ArrayToStr(array: Uint8Array): string {
  let out, i, len;
  out = '';
  len = array.length;
  i = 0;
  while (i < len) {
    out += String.fromCharCode(array[i]);
    ++i;
  }
  return out;
}

