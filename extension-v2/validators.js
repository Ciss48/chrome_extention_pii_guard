function normalizeDigits(value) {
  return value.replace(/[^\d]/g, "");
}

export function isValidLuhn(value) {
  const digits = normalizeDigits(value);
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let even = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (Number.isNaN(n)) return false;
    if (even) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    even = !even;
  }
  return sum % 10 === 0;
}

// VN Căn cước công dân — 12 digits. Structure per Thông tư 07/2016/TT-BCA:
// [3 province][1 century/gender][2 birth-year yy][6 serial].
export function isValidVnCccd(value) {
  const digits = normalizeDigits(value);
  if (digits.length !== 12) return false;
  if (digits[0] !== "0") return false; // province codes 001-096 always start with 0
  const province = Number(digits.slice(0, 3));
  if (province < 1 || province > 96) return false;
  const centuryGender = Number(digits[3]);
  const yy = Number(digits.slice(4, 6));
  const birthYear = 1900 + 100 * Math.floor(centuryGender / 2) + yy;
  // Reject future birth years — also rejects century/gender codes >= 4 until year 2100.
  if (birthYear > new Date().getFullYear()) return false;
  return true;
}

// VN mã số thuế — 10 digits (optionally with a "-NNN" dependent-unit suffix).
// Check digit on the first 10: N10 = 10 - ((Σ weight[i]·N[i]) mod 11).
// Verified against real public MSTs: FPT 0101248141, Viettel 0100109106,
// Vingroup 0101245486, Vinamilk 0300588569, Techcombank 0100230800.
const MST_WEIGHTS = [31, 29, 23, 19, 17, 13, 7, 5, 3];
export function isValidVnMst(value) {
  const digits = normalizeDigits(value);
  if (digits.length !== 10 && digits.length !== 13) return false;
  const core = digits.slice(0, 10);
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += MST_WEIGHTS[i] * Number(core[i]);
  const check = 10 - (sum % 11); // 10 when sum % 11 === 0 -> never a valid single digit
  return check === Number(core[9]);
}

// VN biển số xe — province code is the leading two digits (11-99).
export function isValidVnPlateProvince(value) {
  const match = /^\s*([1-9]\d)/.exec(value);
  if (!match) return false;
  const code = Number(match[1]);
  return code >= 11 && code <= 99;
}

export function isValidUsSsn(value) {
  const match = /^(\d{3})-(\d{2})-(\d{4})$/.exec(value);
  if (!match) return false;
  const [_, area, group, serial] = match;
  if (area === "000" || area === "666" || Number(area) >= 900) return false;
  if (group === "00" || serial === "0000") return false;
  return true;
}

export function isValidPhone(value) {
  const digits = normalizeDigits(value);
  if (digits.length < 10 || digits.length > 15) return false;
  if (digits.length >= 13 && digits.length <= 19 && isValidLuhn(value)) return false;
  // A formatted 12-digit CCCD (e.g. 031-203-567-897) belongs to VN_CCCD, not PHONE.
  if (digits.length === 12 && isValidVnCccd(value)) return false;
  if (/\d{4}[-\s]\d{4}[-\s]\d{4}/.test(value)) return false;
  const hasPhoneFormatting = /[+()\s-]/.test(value);
  if (digits.length >= 12 && !hasPhoneFormatting) return false;
  return true;
}
