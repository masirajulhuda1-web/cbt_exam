/**
 * Dynamic 15-Minute Rotating Token Utility for CBT MA Sirajul Huda Marindi
 *
 * Requirements:
 * - Token rotates automatically every 15 minutes (900 seconds).
 * - Deterministic: all clients and servers calculate identical tokens synchronously.
 * - Non-disruptive: Ongoing active exams (ExamView) are NEVER interrupted.
 * - Required only upon starting or resuming/re-logging into an exam ("login ulang").
 * - Tolerance window: Accepts current slot and previous slot to avoid rejection on boundary seconds.
 */

export const FIFTEEN_MINUTES_MS = 15 * 60 * 1000; // 900,000 ms

// 31 unambiguous uppercase alphanumeric characters (no 0/O, 1/I/L)
const TOKEN_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * 32-bit FNV-1a hash function
 */
function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Fast deterministic Mulberry32 PRNG
 */
function createMulberry32(seed: number) {
  let a = seed;
  return function nextFloat(): number {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a deterministic 6-character uppercase token for a specific exam and 15-minute slot.
 */
export function generate15MinTokenForSlot(examId: string, slot: number): string {
  const seedString = `cbt_shm_15m_${examId || 'global'}_slot_${slot}`;
  const seed = fnv1a32(seedString);
  const rand = createMulberry32(seed);

  let token = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(rand() * TOKEN_CHARSET.length);
    token += TOKEN_CHARSET[idx];
  }
  return token;
}

export interface Token15MinInfo {
  token: string;
  slot: number;
  secondsRemaining: number;
  formattedTimeRemaining: string;
  nextToken: string;
  nextSlotTime: Date;
}

/**
 * Computes current active token, countdown to next rotation, and preview of next token.
 */
export function get15MinTokenInfo(examId: string, now: number = Date.now()): Token15MinInfo {
  const slot = Math.floor(now / FIFTEEN_MINUTES_MS);
  const token = generate15MinTokenForSlot(examId, slot);
  const nextToken = generate15MinTokenForSlot(examId, slot + 1);

  const nextSlotTimestamp = (slot + 1) * FIFTEEN_MINUTES_MS;
  const msRemaining = Math.max(0, nextSlotTimestamp - now);
  const secondsRemaining = Math.floor(msRemaining / 1000);

  const mins = Math.floor(secondsRemaining / 60);
  const secs = secondsRemaining % 60;
  const formattedTimeRemaining = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return {
    token,
    slot,
    secondsRemaining,
    formattedTimeRemaining,
    nextToken,
    nextSlotTime: new Date(nextSlotTimestamp),
  };
}

/**
 * Validates a student's token against:
 * 1. Current 15-minute dynamic token
 * 2. Previous 15-minute dynamic token (grace window for students who got token at boundary)
 * 3. Fallback base/master token if defined on the exam
 */
export function validateExam15MinToken(
  examId: string,
  inputToken: string,
  baseToken?: string,
  now: number = Date.now()
): { valid: boolean; reason?: string } {
  const cleanInput = (inputToken || '').trim().toUpperCase();
  if (!cleanInput) {
    return { valid: false, reason: 'Token ujian wajib diisi.' };
  }

  const currentSlot = Math.floor(now / FIFTEEN_MINUTES_MS);
  const currentToken = generate15MinTokenForSlot(examId, currentSlot);

  // 1. Match current 15-minute window
  if (cleanInput === currentToken) {
    return { valid: true };
  }

  // 2. Match previous 15-minute window (grace tolerance for boundary minutes)
  const prevToken = generate15MinTokenForSlot(examId, currentSlot - 1);
  if (cleanInput === prevToken) {
    return { valid: true };
  }

  // 3. Match static base token if configured by proctor (emergency master token)
  if (baseToken && cleanInput === baseToken.trim().toUpperCase()) {
    return { valid: true };
  }

  return {
    valid: false,
    reason:
      'Token ujian tidak valid atau telah kedaluwarsa. Token berganti otomatis setiap 15 menit. Silakan minta token aktif terbaru ke pengawas ruang.',
  };
}
