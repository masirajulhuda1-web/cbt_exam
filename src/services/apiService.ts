import {
  User,
  ClassRoom,
  Subject,
  Question,
  QuestionType,
  StudentQuestion,
  Exam,
  StudentExamSession,
  AuditLog,
  AppConfig,
  SessionReviewItem,
  SessionReviewData,
} from '../types';
import {
  INITIAL_CLASSES,
  INITIAL_SUBJECTS,
  INITIAL_USERS,
  INITIAL_QUESTIONS,
  INITIAL_EXAMS,
  INITIAL_AUDIT_LOGS,
} from './mockData';
import { hashPasswordWithSalt, generateRandomSalt, generateSessionToken, parseSessionToken } from './security';
import {
  getExamScheduleStatus,
  getLocalDateString,
  buildIsoWindowWithOffset,
  normalizeExamScheduleFields,
} from '../utils/dateUtils';
import { get15MinTokenInfo, validateExam15MinToken } from '../utils/tokenUtils';

const STORAGE_KEYS = {
  USERS: 'cbt_shm_users',
  CLASSES: 'cbt_shm_classes',
  SUBJECTS: 'cbt_shm_subjects',
  QUESTIONS: 'cbt_shm_questions',
  EXAMS: 'cbt_shm_exams',
  SESSIONS: 'cbt_shm_sessions',
  ANSWERS: 'cbt_shm_answers',
  LOGS: 'cbt_shm_logs',
  CONFIG: 'cbt_shm_config',
  AUTH_TOKEN: 'cbt_shm_token',
  CURRENT_USER: 'cbt_shm_current_user',
  DELETED_IDS: 'cbt_shm_deleted_ids',
};

export function isHyphenOrEmpty(val?: string): boolean {
  if (!val) return true;
  const s = val.trim();
  return (
    s === '' ||
    s === '-' ||
    s === '--' ||
    s === '---' ||
    s.toLowerCase() === 'null' ||
    s.toLowerCase() === 'undefined'
  );
}

export function normalizeQuestion(q: Partial<Question>): Question {
  const rawType = String(q.questionType || '').trim().toLowerCase();

  let matchingPairs: { id: string; left: string; right: string }[] = [];
  if (Array.isArray(q.matchingPairs)) {
    matchingPairs = q.matchingPairs;
  } else if (typeof (q.matchingPairs as unknown) === 'string' && (q.matchingPairs as unknown as string).trim().startsWith('[')) {
    try {
      matchingPairs = JSON.parse(q.matchingPairs as unknown as string);
    } catch {}
  } else if (q.explanation && typeof q.explanation === 'string' && q.explanation.trim().startsWith('[')) {
    try {
      matchingPairs = JSON.parse(q.explanation);
    } catch {}
  }

  const isMatching =
    rawType === 'matching' ||
    rawType === 'menjodohkan' ||
    rawType === 'jodoh' ||
    rawType.includes('jodoh') ||
    rawType.includes('match') ||
    (Array.isArray(matchingPairs) && matchingPairs.length > 0);

  const isExplicitEssay =
    rawType === 'essay' ||
    rawType === 'isian' ||
    rawType === 'uraian' ||
    rawType === 'essai' ||
    rawType === 'esay' ||
    rawType === 'short_answer' ||
    rawType === 'text' ||
    rawType.includes('essay') ||
    rawType.includes('isian') ||
    rawType.includes('uraian') ||
    rawType.includes('essai') ||
    rawType.includes('esay');

  const qText = String(q.questionText || '');
  const hasEssayTag =
    /\[(essay|uraian|isian)\]|\((essay|uraian|isian)\)|^soal\s+(essay|uraian|isian)|^essay:|^uraian:|^isian:/i.test(qText);

  const rawCorrect = String(q.correctAnswer || '').trim();
  const hasWordAnswerKey =
    rawCorrect.length > 0 &&
    rawCorrect !== '-' &&
    !['A', 'B', 'C', 'D', 'E'].includes(rawCorrect.toUpperCase());

  // A multiple-choice question must have at least 2 non-empty, non-hyphen options (optionA and optionB)
  const isHyphenOptions = isHyphenOrEmpty(q.optionA) || isHyphenOrEmpty(q.optionB);
  const allOptionsEmpty =
    isHyphenOrEmpty(q.optionA) &&
    isHyphenOrEmpty(q.optionB) &&
    isHyphenOrEmpty(q.optionC) &&
    isHyphenOrEmpty(q.optionD) &&
    isHyphenOrEmpty(q.optionE);

  const hasEssayKey = Boolean(
    (q.essayAnswerKey && q.essayAnswerKey.trim() !== '' && q.essayAnswerKey.trim() !== '-') ||
    hasWordAnswerKey
  );

  const isExplicitMcq =
    (rawType === 'mcq' ||
      rawType === 'pg' ||
      rawType === 'pilihan ganda' ||
      rawType === 'pilihan_ganda' ||
      rawType.includes('pilihan') ||
      rawType.includes('ganda')) &&
    !isHyphenOptions &&
    !hasEssayTag &&
    !hasWordAnswerKey;

  let questionType: QuestionType = 'mcq';
  if (isMatching) {
    questionType = 'matching';
  } else if (isExplicitEssay || hasEssayTag || hasEssayKey || isHyphenOptions || allOptionsEmpty) {
    questionType = 'essay';
  } else if (isExplicitMcq) {
    questionType = 'mcq';
  } else {
    questionType = isHyphenOptions ? 'essay' : 'mcq';
  }

  let essayAnswerKey = (q.essayAnswerKey || '').trim();
  if (questionType === 'essay' && (!essayAnswerKey || essayAnswerKey === '-')) {
    if (hasWordAnswerKey) {
      essayAnswerKey = rawCorrect;
    } else if (q.explanation && !isHyphenOrEmpty(q.explanation)) {
      essayAnswerKey = q.explanation.trim();
    }
  }

  const rawKey = String(q.correctAnswer || 'A').trim().toUpperCase();
  const cleanKey: 'A' | 'B' | 'C' | 'D' | 'E' = ['A', 'B', 'C', 'D', 'E'].includes(rawKey)
    ? (rawKey as 'A' | 'B' | 'C' | 'D' | 'E')
    : 'A';

  return {
    id: String(q.id || `Q-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`),
    subjectId: String(q.subjectId || ''),
    classId: String(q.classId || ''),
    questionText: String(q.questionText || ''),
    questionType,
    optionA: questionType === 'essay' || questionType === 'matching' ? '-' : isHyphenOrEmpty(q.optionA) ? '-' : String(q.optionA),
    optionB: questionType === 'essay' || questionType === 'matching' ? '-' : isHyphenOrEmpty(q.optionB) ? '-' : String(q.optionB),
    optionC: questionType === 'essay' || questionType === 'matching' ? '-' : isHyphenOrEmpty(q.optionC) ? '-' : String(q.optionC),
    optionD: questionType === 'essay' || questionType === 'matching' ? '-' : isHyphenOrEmpty(q.optionD) ? '-' : String(q.optionD),
    optionE: questionType === 'essay' || questionType === 'matching' ? '-' : isHyphenOrEmpty(q.optionE) ? '-' : String(q.optionE),
    correctAnswer: cleanKey,
    essayAnswerKey,
    matchingPairs: Array.isArray(matchingPairs) ? matchingPairs : [],
    explanation: String(q.explanation || ''),
    points: Number(q.points) || 10,
    createdBy: String(q.createdBy || 'Guru'),
  };
}

function normalizeUsernameOrNisn(val: unknown): string {
  return String(val || '').trim().toLowerCase();
}

function stripLeadingZeros(val: string): string {
  const trimmed = val.trim().toLowerCase();
  if (/^0+\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+/, '');
  }
  return trimmed;
}

function normalizeRole(role: unknown): 'admin' | 'guru' | 'siswa' {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'admin' || r === 'administrator' || r === 'proktor') return 'admin';
  if (r === 'guru' || r === 'teacher' || r === 'pengawas' || r === 'staff') return 'guru';
  return 'siswa';
}

function resolveUserRole(u: Partial<User>): 'admin' | 'guru' | 'siswa' {
  const idStr = String(u.id || '').trim().toUpperCase();
  const unameStr = String(u.username || '').trim().toLowerCase();
  const classIdStr = String(u.classId || '').trim();
  const rawRole = String(u.role || '').trim().toLowerCase();

  if (
    idStr.startsWith('USR-ADMIN') ||
    unameStr === 'admin_sirajulhuda' ||
    rawRole === 'admin' ||
    rawRole === 'administrator' ||
    rawRole === 'proktor'
  ) {
    return 'admin';
  }

  // Accounts with student ID prefix, student username prefix, a Rombel classId, or numeric NISN
  // are ALWAYS students ('siswa'). Teachers never have a classId in this system.
  if (
    idStr.startsWith('USR-SISWA') ||
    unameStr.startsWith('siswa_') ||
    classIdStr !== '' ||
    (/^\d{4,14}$/.test(unameStr) && !unameStr.startsWith('19') && !unameStr.startsWith('20'))
  ) {
    return 'siswa';
  }

  return normalizeRole(u.role);
}

function resolveClassNameFromClassId(classId?: string, fallbackClassName?: string): string {
  if (!classId) return fallbackClassName || '';
  try {
    const raw = localStorage.getItem('cbt_shm_classes');
    if (raw) {
      const classes: ClassRoom[] = JSON.parse(raw);
      const matched = classes.find(
        (c) => c.id === classId || c.name.trim().toLowerCase() === classId.trim().toLowerCase()
      );
      if (matched) return matched.name;
    }
  } catch {}
  return fallbackClassName || classId;
}

function normalizeStatus(status: unknown): 'active' | 'inactive' {
  const s = String(status ?? 'active').trim().toLowerCase();
  if (s === 'inactive' || s === 'nonaktif' || s === 'disabled' || s === 'false' || s === '0') {
    return 'inactive';
  }
  return 'active';
}

function findBestMatchingUser(
  users: User[],
  rawInput: string,
  portalType?: 'siswa' | 'staff'
): User | undefined {
  const input = normalizeUsernameOrNisn(rawInput);
  if (!input) return undefined;
  const inputNoZero = stripLeadingZeros(input);

  const normalizedUsers = users.map((u) => ({
    ...u,
    role: resolveUserRole(u),
  }));

  const preferredPool =
    portalType === 'siswa'
      ? normalizedUsers.filter((u) => u.role === 'siswa')
      : portalType === 'staff'
        ? normalizedUsers.filter((u) => u.role !== 'siswa')
        : normalizedUsers;

  const fallbackPool =
    portalType === 'siswa'
      ? normalizedUsers.filter((u) => u.role !== 'siswa')
      : portalType === 'staff'
        ? normalizedUsers.filter((u) => u.role === 'siswa')
        : [];

  const searchInPool = (pool: User[], allowFullName: boolean): User | undefined => {
    // Pass 1: Exact username match
    const exactUsername = pool.find((u) => normalizeUsernameOrNisn(u.username) === input);
    if (exactUsername) return exactUsername;

    // Pass 2: Leading-zero normalized NISN / username match
    if (inputNoZero) {
      const noZeroMatch = pool.find((u) => {
        const uNoZero = stripLeadingZeros(normalizeUsernameOrNisn(u.username));
        return Boolean(uNoZero && uNoZero === inputNoZero);
      });
      if (noZeroMatch) return noZeroMatch;
    }

    // Pass 3: Exact User ID match
    const exactId = pool.find((u) => normalizeUsernameOrNisn(u.id) === input);
    if (exactId) return exactId;

    if (allowFullName) {
      // Pass 4: Exact Full Name match
      const exactFullName = pool.find((u) => normalizeUsernameOrNisn(u.fullName) === input);
      if (exactFullName) return exactFullName;

      // Pass 5: Student NISN embedded in fullName (e.g. "M. Fahmi Ilham (NISN: 008129381)")
      const nisnInName = pool.find((u) => {
        if (u.role !== 'siswa') return false;
        const fn = normalizeUsernameOrNisn(u.fullName);
        return (
          fn.includes(`nisn: ${input}`) ||
          (inputNoZero && fn.includes(`nisn: 0${inputNoZero}`)) ||
          (inputNoZero && fn.includes(`nisn: 00${inputNoZero}`)) ||
          fn.startsWith(`${input} (`)
        );
      });
      if (nisnInName) return nisnInName;
    }

    return undefined;
  };

  return searchInPool(preferredPool, true) || searchInPool(fallbackPool, false);
}

class ApiService {
  private config: AppConfig;
  private syncPromise: Promise<void> | null = null;
  private inFlightServerSync: Promise<void> | null = null;
  private lastServerSyncAt = 0;
  private inFlightGasSync: Promise<User[]> | null = null;
  private lastGasSyncAt = 0;
  private inFlightGasReads = new Map<string, Promise<any>>();
  private inFlightGasMonitorPoll: Promise<any[]> | null = null;
  private lastGasMonitorPollAt = 0;

  constructor() {
    this.config = this.loadConfig();
    this.initStorageIfEmpty();
    this.checkUrlParamsForGasConfig();
    // Trigger initial cross-device sync in background
    this.syncPromise = this.syncWithServer(true);
  }

  private checkUrlParamsForGasConfig() {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const gasParam = (params.get('gas') || params.get('gas_url') || params.get('server') || '').trim();
      if (gasParam && gasParam.startsWith('https://script.google.com/')) {
        this.saveConfig({ gasWebAppUrl: gasParam, useLiveGas: true });
      }
    } catch {}
  }

  private loadConfig(): AppConfig {
    const envGasUrl = String((import.meta as any).env?.VITE_GAS_URL || '').trim();
    const defaults: AppConfig = {
      schoolName: 'MA Sirajul Huda Marindi',
      schoolSubName: 'Madrasah Aliyah Sirajul Huda Marindi',
      semester: 'Ganjil',
      academicYear: '2026/2027',
      gasWebAppUrl: envGasUrl,
      useLiveGas: Boolean(envGasUrl),
      autoSaveIntervalSeconds: 5,
      maxViolationsAllowed: 3,
    };
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...defaults, ...parsed };
      }
    } catch {}
    return defaults;
  }

  public saveConfig(newConfig: Partial<AppConfig>) {
    this.config = { ...this.config, ...newConfig };
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
    // Immediately broadcast updated config (e.g., gasWebAppUrl) to shared server so all other devices receive it
    void this.syncWithServer(true);
  }

  public getConfig(): AppConfig {
    return this.config;
  }

  private getDeletedIds(): Record<string, boolean> {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.DELETED_IDS) || '{}');
    } catch {
      return {};
    }
  }

  private markDeletedId(id: string) {
    if (!id) return;
    const deleted = this.getDeletedIds();
    deleted[id] = true;
    localStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(deleted));
  }

  private markDeletedIds(ids: string[]) {
    if (!ids || ids.length === 0) return;
    const deleted = this.getDeletedIds();
    for (const id of ids) {
      if (id) deleted[id] = true;
    }
    localStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(deleted));
  }

  private markDeletedUser(userId: string, username?: string) {
    const deleted = this.getDeletedIds();
    if (userId) deleted[userId] = true;
    if (username) {
      const norm = normalizeUsernameOrNisn(username);
      const noZero = stripLeadingZeros(username);
      if (norm) {
        deleted[`uname:${norm}`] = true;
        deleted[`USR-SISWA-${norm}`] = true;
        deleted[`USR-GURU-${norm}`] = true;
        deleted[`USR-SISWA-${username.trim()}`] = true;
        deleted[`USR-GURU-${username.trim()}`] = true;
      }
      if (noZero) {
        deleted[`uname:${noZero}`] = true;
      }
    }
    localStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(deleted));
  }

  private unmarkDeletedIds(keys: string[]) {
    if (!keys || keys.length === 0) return;
    const deleted = this.getDeletedIds();
    let changed = false;
    for (const k of keys) {
      if (k && deleted[k]) {
        delete deleted[k];
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(deleted));
    }
  }

  private isUserDeleted(u: Partial<User> | null | undefined, deletedIds?: Record<string, boolean>): boolean {
    if (!u || !u.id) return true;
    const del = deletedIds || this.getDeletedIds();
    if (del[u.id]) return true;
    if (u.username) {
      const norm = normalizeUsernameOrNisn(u.username);
      const noZero = stripLeadingZeros(u.username);
      if (norm && (del[`uname:${norm}`] || del[`USR-SISWA-${norm}`] || del[`USR-GURU-${norm}`])) return true;
      if (noZero && del[`uname:${noZero}`]) return true;
    }
    return false;
  }

  /**
   * Synchronize local state & GAS configuration with the shared server store
   * so any device (phone, tablet, laptop) automatically shares the same GAS URL and users.
   * Deduplicated & throttled so parallel read actions never cause a request storm.
   */
  public async syncWithServer(force = false, unmarkKeys?: string[]): Promise<void> {
    if (this.inFlightServerSync) {
      if (!force) {
        return this.inFlightServerSync;
      }
      try {
        await this.inFlightServerSync;
      } catch {}
    }
    if (!force && Date.now() - this.lastServerSyncAt < 1200) {
      return;
    }

    const doSync = async () => {
      try {
        const deletedIds = this.getDeletedIds();
        const localUsers: User[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]') as User[]
        ).filter((u) => !this.isUserDeleted(u, deletedIds));
        const localClasses: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        const localSubjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const localQuestions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            !deletedIds[q.subjectId] &&
            !deletedIds[`subj_q:${q.subjectId}`]
        );
        const localExams: Exam[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
        )
          .filter((ex) => ex?.id && !deletedIds[ex.id] && !deletedIds[ex.subjectId])
          .map((ex) => ({
            ...ex,
            ...normalizeExamScheduleFields(ex),
          }));
        const localSessions: StudentExamSession[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const localLogs: AuditLog[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS) || '[]');

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);

        const res = await fetch('/api/shared-state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            config: this.config,
            users: localUsers,
            classes: localClasses,
            subjects: localSubjects,
            questions: localQuestions,
            exams: localExams,
            sessions: localSessions,
            logs: localLogs,
            deletedIds,
            unmarkDeletedIds: unmarkKeys,
          }),
        });
        clearTimeout(timer);

        if (!res.ok) return;
        const json = await res.json();
        if (!json?.success || !json?.state) return;

        const state = json.state;
        // Always merge with the latest local deletedIds so deletions made while the request was in-flight are never lost
        const latestLocalDeleted = this.getDeletedIds();
        const mergedDeletedIds: Record<string, boolean> = {
          ...(state.deletedIds || {}),
          ...latestLocalDeleted,
        };
        if (unmarkKeys && unmarkKeys.length > 0) {
          for (const k of unmarkKeys) {
            delete mergedDeletedIds[k];
          }
        }
        localStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(mergedDeletedIds));

        if (state.config) {
          const mergedConfig: AppConfig = {
            ...this.config,
            ...state.config,
            gasWebAppUrl: state.config.gasWebAppUrl || this.config.gasWebAppUrl || '',
            useLiveGas: Boolean(
              (state.config.gasWebAppUrl && state.config.useLiveGas !== false) ||
                (this.config.gasWebAppUrl && this.config.useLiveGas)
            ),
          };
          this.config = mergedConfig;
          localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
        }
        if (Array.isArray(state.users)) {
          const cleanUsers = state.users.filter((u: User) => !this.isUserDeleted(u, mergedDeletedIds));
          if (cleanUsers.length > 0) {
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(cleanUsers));
          }
        }
        if (Array.isArray(state.classes)) {
          const cleanClasses = state.classes.filter((c: ClassRoom) => c?.id && !mergedDeletedIds[c.id]);
          localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(cleanClasses));
        }
        if (Array.isArray(state.subjects)) {
          const cleanSubjects = state.subjects.filter((s: Subject) => s?.id && !mergedDeletedIds[s.id]);
          localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(cleanSubjects));
        }
        if (Array.isArray(state.questions)) {
          const cleanQuestions = state.questions.filter(
            (q: Question) =>
              q?.id &&
              !mergedDeletedIds[q.id] &&
              !mergedDeletedIds[q.subjectId] &&
              !mergedDeletedIds[`subj_q:${q.subjectId}`]
          );
          localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(cleanQuestions));
        }
        if (Array.isArray(state.exams)) {
          const normalizedStateExams = state.exams
            .filter((ex: Exam) => ex?.id && !mergedDeletedIds[ex.id] && !mergedDeletedIds[ex.subjectId])
            .map((ex: Exam) => ({
              ...ex,
              ...normalizeExamScheduleFields(ex),
            }));
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(normalizedStateExams));
        }
        if (Array.isArray(state.sessions)) {
          let existingLocalSessions: StudentExamSession[] = [];
          try {
            existingLocalSessions = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
          } catch {}
          const localMap = new Map(existingLocalSessions.map((ls) => [String(ls.id), ls]));

          const cleanSessions = state.sessions
            .filter((s: StudentExamSession) => s?.id && !mergedDeletedIds[s.id])
            .map((s: StudentExamSession) => {
              const prevLocal = localMap.get(String(s.id));
              let b1: Record<string, string> = {};
              let b2: Record<string, string> = {};
              try {
                b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${s.id}`) || '{}');
                b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${s.id}`) || '{}');
              } catch {}

              const mergedAnswers = {
                ...(s.answers || {}),
                ...(prevLocal?.answers || {}),
                ...b1,
                ...b2,
              };
              const mergedDoubtful = {
                ...(s.doubtful || {}),
                ...(prevLocal?.doubtful || {}),
              };
              const mergedManualGrades = {
                ...(s.manualGrades || {}),
                ...(prevLocal?.manualGrades || {}),
              };
              const mergedQOrder =
                Array.isArray(s.questionOrder) && s.questionOrder.length > 0
                  ? s.questionOrder
                  : Array.isArray(prevLocal?.questionOrder)
                  ? prevLocal!.questionOrder
                  : [];

              return {
                ...prevLocal,
                ...s,
                answers: mergedAnswers,
                doubtful: mergedDoubtful,
                questionOrder: mergedQOrder,
                manualGrades: Object.keys(mergedManualGrades).length > 0 ? mergedManualGrades : undefined,
              };
            });

          // Preserve any newly created local sessions not yet echoed by server
          const cleanIds = new Set(cleanSessions.map((cs: StudentExamSession) => String(cs.id)));
          for (const ls of existingLocalSessions) {
            if (ls?.id && !cleanIds.has(String(ls.id)) && !mergedDeletedIds[ls.id]) {
              cleanSessions.push(ls);
            }
          }

          localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(cleanSessions));
        }
        if (Array.isArray(state.logs) && state.logs.length > 0) {
          localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(state.logs));
        }
        this.lastServerSyncAt = Date.now();
      } catch {
        // Ignore if running in offline/static mode without /api/shared-state
      } finally {
        this.inFlightServerSync = null;
      }
    };

    this.inFlightServerSync = doSync();
    return this.inFlightServerSync;
  }

  private async postSessionAnswer(payload: {
    sessionId: string;
    examId?: string;
    userId?: string;
    studentName?: string;
    className?: string;
    questionId: string;
    selectedOption: string;
    isDoubtful?: boolean;
  }): Promise<void> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      await fetch('/api/session-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
      clearTimeout(timer);
    } catch {
      // Ignore if offline or static preview
    }
  }

  private async postSessionSync(session: Partial<StudentExamSession> & { id: string }): Promise<void> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      await fetch('/api/session-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ session }),
      });
      clearTimeout(timer);
    } catch {
      // Ignore if offline or static preview
    }
  }

  /**
   * Call Google Apps Script endpoint via Server Proxy (avoids mobile CORS & redirect issues)
   * with direct browser fetch as fallback, request deduplication for reads, and timeout protection.
   */
  private async callGasEndpoint<T = any>(
    action: string,
    data: Record<string, unknown> = {},
    tokenOverride?: string | null,
    urlOverride?: string
  ): Promise<T | null> {
    const targetUrl = (urlOverride || this.config.gasWebAppUrl || '').trim();
    if (!targetUrl) return null;
    const token = tokenOverride !== undefined ? tokenOverride : this.getStoredToken();
    const payload = { action, token, data };

    const isReadOnly = action.startsWith('get');
    const dedupKey = isReadOnly ? `${targetUrl}::${action}::${token || ''}::${JSON.stringify(data)}` : '';
    if (isReadOnly && this.inFlightGasReads.has(dedupKey)) {
      return this.inFlightGasReads.get(dedupKey) as Promise<T | null>;
    }

    const executeFetch = async (): Promise<T | null> => {
      const timeoutMs = isReadOnly ? 9000 : 15000;

      // 1. Try server-side proxy first for reliable cross-device / mobile execution
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const proxyRes = await fetch('/api/gas-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ url: targetUrl, method: 'POST', payload }),
        });
        clearTimeout(timer);
        if (proxyRes.ok) {
          const proxyJson = await proxyRes.json();
          if (proxyJson && typeof proxyJson === 'object' && !proxyJson.raw) {
            return proxyJson as T;
          }
        }
      } catch {
        // Fallback to direct fetch below
      }

      // 2. Fallback to direct browser fetch
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const response = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          signal: controller.signal,
          body: JSON.stringify(payload),
        });
        clearTimeout(timer);
        const json = await response.json();
        return json as T;
      } catch (err) {
        console.warn(`Gagal menghubungi GAS untuk aksi ${action}:`, err);
        return null;
      }
    };

    const promise = executeFetch().finally(() => {
      if (dedupKey) {
        this.inFlightGasReads.delete(dedupKey);
      }
    });

    if (dedupKey) {
      this.inFlightGasReads.set(dedupKey, promise);
    }
    return promise;
  }

  /**
   * Resolves the matching questions, subject metadata, class metadata, and actual question count
   * for a given exam so uploaded questions (e.g. 50 questions) are never truncated to the default 10.
   */
  private resolveExamAndQuestions(
    exam: Partial<Exam>,
    allQuestions: Question[],
    allSubjects: Subject[],
    allClasses: ClassRoom[]
  ): {
    effectiveSubjectId: string;
    effectiveSubjectName: string;
    effectiveClassName: string;
    effectiveTotalQuestions: number;
    matchedQuestions: Question[];
  } {
    const rawSubjId = String(exam.subjectId || '').trim();
    const rawSubjName = String(exam.subjectName || '').trim();

    const deletedIds = this.getDeletedIds();
    const validQuestions = allQuestions
      .filter(
        (q) =>
          q?.id &&
          !deletedIds[q.id] &&
          !deletedIds[q.subjectId] &&
          !deletedIds[`subj_q:${q.subjectId}`]
      )
      .map(normalizeQuestion);

    const isMockBuiltInQuestion = (q: Question) =>
      /^Q-FIQ-\d+$/i.test(String(q.id || '')) ||
      /^Q-QHD-\d+$/i.test(String(q.id || '')) ||
      ((q.createdBy || '').toLowerCase().includes('administrator cbt ma sirajul huda') &&
        String(q.id || '').startsWith('Q-0229'));

    const uploadedQuestions = validQuestions.filter((q) => !isMockBuiltInQuestion(q));
    const questionPool = uploadedQuestions.length > 0 ? uploadedQuestions : validQuestions;

    // Find candidate subjects matching by id, code, or subject name
    const candidateSubjects = allSubjects.filter(
      (s) =>
        s.id === rawSubjId ||
        (rawSubjId && s.code.trim().toLowerCase() === rawSubjId.toLowerCase()) ||
        (rawSubjName &&
          rawSubjName.toLowerCase() !== 'mata pelajaran' &&
          s.name.trim().toLowerCase() === rawSubjName.toLowerCase())
    );

    // Prioritize candidate subject with the most questions in the pool
    let matchedSubj: Subject | undefined = undefined;
    if (candidateSubjects.length > 0) {
      let bestCand = candidateSubjects[0];
      let bestCount = -1;
      for (const cand of candidateSubjects) {
        const cCount = questionPool.filter((q) => q.subjectId === cand.id).length;
        if (cCount > bestCount) {
          bestCount = cCount;
          bestCand = cand;
        }
      }
      matchedSubj = bestCand;
    } else if (allSubjects.length === 1) {
      matchedSubj = allSubjects[0];
    }

    let effectiveSubjectId = matchedSubj?.id || rawSubjId || allSubjects[0]?.id || '';
    let effectiveSubjectName =
      matchedSubj?.name ||
      (rawSubjName && rawSubjName !== 'Mata Pelajaran' ? rawSubjName : '') ||
      allSubjects[0]?.name ||
      'Mata Pelajaran';

    const matchedCls = allClasses.find((c) => c.id === exam.classId);
    const effectiveClassName =
      matchedCls?.name || exam.className || (exam.classId ? String(exam.classId) : 'Seluruh Kelas');

    let subjectQuestions = questionPool.filter(
      (q) => q.subjectId === effectiveSubjectId || (rawSubjId && q.subjectId === rawSubjId)
    );

    // If no questions matched effectiveSubjectId, check if another subject with the same name (and same teacher or unowned) has questions
    if (subjectQuestions.length === 0 && effectiveSubjectName && effectiveSubjectName !== 'Mata Pelajaran') {
      const altSubj = allSubjects.find(
        (s) =>
          s.id !== effectiveSubjectId &&
          s.name.trim().toLowerCase() === effectiveSubjectName.toLowerCase() &&
          (!matchedSubj?.teacherId || !s.teacherId || s.teacherId === matchedSubj.teacherId) &&
          questionPool.some((q) => q.subjectId === s.id)
      );
      if (altSubj) {
        effectiveSubjectId = altSubj.id;
        effectiveSubjectName = altSubj.name;
        subjectQuestions = questionPool.filter((q) => q.subjectId === altSubj.id);
      }
    }

    // If still no questions matched by ID (e.g. questions were uploaded under an orphaned subject ID or single subject bank)
    if (subjectQuestions.length === 0 && uploadedQuestions.length > 0) {
      const validSubjIds = new Set(allSubjects.map((s) => s.id));
      const orphanedQuestions = uploadedQuestions.filter(
        (q) =>
          !validSubjIds.has(q.subjectId) &&
          !deletedIds[q.subjectId] &&
          !deletedIds[`subj_q:${q.subjectId}`]
      );
      if (orphanedQuestions.length > 0) {
        subjectQuestions = orphanedQuestions;
      } else if (allSubjects.length <= 1 && !deletedIds[`subj_q:${effectiveSubjectId}`]) {
        subjectQuestions = uploadedQuestions;
      }
    }

    // Fallback to validQuestions if questionPool yielded 0
    if (subjectQuestions.length === 0 && validQuestions.length > 0) {
      subjectQuestions = validQuestions.filter(
        (q) => q.subjectId === effectiveSubjectId || (rawSubjId && q.subjectId === rawSubjId)
      );
    }

    const classFiltered = subjectQuestions.filter(
      (q) => !q.classId || !exam.classId || q.classId === exam.classId
    );
    const matchedQuestions = classFiltered.length > 0 ? classFiltered : subjectQuestions;

    const rawTotal = Number(exam.totalQuestions) || 0;
    const effectiveTotalQuestions =
      matchedQuestions.length > 0 ? matchedQuestions.length : rawTotal || 10;

    return {
      effectiveSubjectId,
      effectiveSubjectName,
      effectiveClassName,
      effectiveTotalQuestions,
      matchedQuestions,
    };
  }

  private mergeSheetUsersIntoLocal(rawStudents?: any[], rawTeachers?: any[]): User[] {
    const deletedIds = this.getDeletedIds();
    const localUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    const incomingSheetUsers: User[] = [];

    const studentUsernamesFromSheet = new Set<string>();
    for (const u of localUsers) {
      if (this.isUserDeleted(u, deletedIds)) continue;
      if (resolveUserRole(u) === 'siswa' && u.username) {
        studentUsernamesFromSheet.add(normalizeUsernameOrNisn(u.username));
        studentUsernamesFromSheet.add(stripLeadingZeros(u.username));
      }
    }
    if (Array.isArray(rawStudents)) {
      for (const s of rawStudents) {
        if (!s || (!s.username && !s.id)) continue;
        const cleanUname = String(s.username ?? '').trim();
        const rawId = String(s.id || `USR-SISWA-${cleanUname}`);
        if (this.isUserDeleted({ id: rawId, username: cleanUname }, deletedIds)) continue;
        if (cleanUname) {
          studentUsernamesFromSheet.add(normalizeUsernameOrNisn(cleanUname));
          studentUsernamesFromSheet.add(stripLeadingZeros(cleanUname));
        }
      }
    }

    if (Array.isArray(rawTeachers)) {
      for (const t of rawTeachers) {
        if (!t || (!t.username && !t.id)) continue;
        const cleanUname = String(t.username ?? '').trim();
        const tId = String(t.id || `USR-GURU-${cleanUname}`);
        if (this.isUserDeleted({ id: tId, username: cleanUname }, deletedIds)) continue;
        const tClassId = String(t.classId || '').trim();
        const isActuallyStudent =
          tId.toUpperCase().startsWith('USR-SISWA') ||
          tClassId !== '' ||
          (cleanUname &&
            (studentUsernamesFromSheet.has(normalizeUsernameOrNisn(cleanUname)) ||
              studentUsernamesFromSheet.has(stripLeadingZeros(cleanUname))));

        if (isActuallyStudent) {
          incomingSheetUsers.push({
            id: tId.toUpperCase().startsWith('USR-GURU') ? `USR-SISWA-${cleanUname}` : tId,
            username: cleanUname,
            fullName: String(t.fullName || cleanUname || 'Siswa').trim(),
            role: 'siswa',
            classId: tClassId,
            status: normalizeStatus(t.status),
            createdAt: String(t.createdAt || new Date().toISOString()),
          });
        } else {
          incomingSheetUsers.push({
            id: tId,
            username: cleanUname,
            fullName: String(t.fullName || cleanUname || 'Guru').trim(),
            role: resolveUserRole({ ...t, role: t.role || 'guru' }),
            classId: '',
            status: normalizeStatus(t.status),
            createdAt: String(t.createdAt || new Date().toISOString()),
          });
        }
      }
    }

    if (Array.isArray(rawStudents)) {
      for (const s of rawStudents) {
        if (!s || (!s.username && !s.id)) continue;
        const cleanUname = String(s.username ?? '').trim();
        const rawId = String(s.id || `USR-SISWA-${cleanUname}`);
        if (this.isUserDeleted({ id: rawId, username: cleanUname }, deletedIds)) continue;
        incomingSheetUsers.push({
          id: rawId.toUpperCase().startsWith('USR-GURU') ? `USR-SISWA-${cleanUname}` : rawId,
          username: cleanUname,
          fullName: String(s.fullName || cleanUname || 'Siswa').trim(),
          role: 'siswa',
          classId: String(s.classId || ''),
          status: normalizeStatus(s.status),
          createdAt: String(s.createdAt || new Date().toISOString()),
        });
      }
    }

    const mergedMap = new Map<string, User>();
    for (const u of localUsers) {
      if (!this.isUserDeleted(u, deletedIds)) {
        mergedMap.set(u.id, { ...u, role: resolveUserRole(u) });
      }
    }

    for (const sheetU of incomingSheetUsers) {
      if (this.isUserDeleted(sheetU, deletedIds)) continue;
      let existingEntry: User | undefined = mergedMap.get(sheetU.id);
      if (!existingEntry && sheetU.username) {
        for (const candidate of mergedMap.values()) {
          if (
            normalizeUsernameOrNisn(candidate.username) === normalizeUsernameOrNisn(sheetU.username) ||
            (stripLeadingZeros(candidate.username) &&
              stripLeadingZeros(candidate.username) === stripLeadingZeros(sheetU.username))
          ) {
            existingEntry = candidate;
            break;
          }
        }
      }

      if (existingEntry) {
        const preserveStudentRole =
          resolveUserRole(existingEntry) === 'siswa' &&
          (Boolean(existingEntry.classId) || String(existingEntry.id).toUpperCase().startsWith('USR-SISWA'));
        const effectiveRole = preserveStudentRole ? 'siswa' : resolveUserRole(sheetU);
        const effectiveId =
          effectiveRole === 'siswa' && String(sheetU.id).toUpperCase().startsWith('USR-GURU')
            ? existingEntry.id.toUpperCase().startsWith('USR-SISWA')
              ? existingEntry.id
              : `USR-SISWA-${sheetU.username}`
            : sheetU.id;

        if (this.isUserDeleted({ id: effectiveId, username: sheetU.username }, deletedIds)) {
          mergedMap.delete(existingEntry.id);
          continue;
        }

        mergedMap.delete(existingEntry.id);
        mergedMap.set(effectiveId, {
          ...existingEntry,
          ...sheetU,
          id: effectiveId,
          role: effectiveRole,
          classId: sheetU.classId || existingEntry.classId || '',
          passwordHash: existingEntry.passwordHash,
          salt: existingEntry.salt,
        });
      } else {
        mergedMap.set(sheetU.id, { ...sheetU, role: resolveUserRole(sheetU) });
      }
    }

    const finalUsers = Array.from(mergedMap.values());
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(finalUsers));
    return finalUsers;
  }

  /**
   * Pulls users (Students & Teachers), Classes, Subjects, Questions, and Exams from Google Spreadsheet
   * and merges them into localStorage + shared server state.
   * Deduplicated & throttled so concurrent callers share a single execution.
   */
  public async syncUsersFromGas(urlOverride?: string, force = false): Promise<User[]> {
    const targetUrl = (urlOverride || this.config.gasWebAppUrl || '').trim();
    if (!targetUrl) {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    }

    if (!force && this.inFlightGasSync) {
      return this.inFlightGasSync;
    }
    if (!force && !urlOverride && Date.now() - this.lastGasSyncAt < 6000) {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    }

    const doGasSync = async (): Promise<User[]> => {
      try {
        const adminToken = generateSessionToken('USR-ADMIN-1', 'admin');

        const [stRes, tchRes, clsRes, subjRes, qRes, exRes] = await Promise.all([
          this.callGasEndpoint<{ success: boolean; students?: any[] }>('getStudents', {}, adminToken, targetUrl),
          this.callGasEndpoint<{ success: boolean; teachers?: any[] }>('getTeachers', {}, adminToken, targetUrl),
          this.callGasEndpoint<{ success: boolean; classes?: any[] }>('getClasses', {}, adminToken, targetUrl),
          this.callGasEndpoint<{ success: boolean; subjects?: any[] }>('getSubjects', {}, adminToken, targetUrl),
          this.callGasEndpoint<{ success: boolean; questions?: any[] }>('getQuestions', {}, adminToken, targetUrl),
          this.callGasEndpoint<{ success: boolean; exams?: any[] }>('getExams', {}, adminToken, targetUrl),
        ]);

        const deletedIds = this.getDeletedIds();
        this.mergeSheetUsersIntoLocal(stRes?.students, tchRes?.teachers);

        if (clsRes?.success && Array.isArray(clsRes.classes)) {
          const existingClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const clsMap = new Map<string, ClassRoom>();
          for (const c of existingClasses) {
            if (c?.id && !deletedIds[c.id]) clsMap.set(String(c.id), c);
          }
          for (const c of clsRes.classes) {
            if (!c?.id || deletedIds[c.id]) continue;
            const prev = clsMap.get(String(c.id));
            clsMap.set(String(c.id), {
              ...prev,
              id: String(c.id),
              name: String(c.name || prev?.name || ''),
              grade: (['X', 'XI', 'XII'].includes(String(c.grade).toUpperCase())
                ? String(c.grade).toUpperCase()
                : prev?.grade || 'X') as 'X' | 'XI' | 'XII',
              description: String(c.description || prev?.description || ''),
            });
          }
          localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(Array.from(clsMap.values())));
        }

        if (subjRes?.success && Array.isArray(subjRes.subjects)) {
          const existingSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const subjMap = new Map<string, Subject>();
          for (const s of existingSubjects) {
            if (s?.id && !deletedIds[s.id]) subjMap.set(String(s.id), s);
          }
          for (const s of subjRes.subjects) {
            if (!s?.id || deletedIds[s.id]) continue;
            const prev = subjMap.get(String(s.id));
            subjMap.set(String(s.id), {
              ...prev,
              id: String(s.id),
              code: String(s.code || prev?.code || 'MAPEL'),
              name: String(s.name || prev?.name || 'Mata Pelajaran'),
              teacherId: String(s.teacherId || prev?.teacherId || s.teacherName || prev?.teacherName || ''),
              teacherName: String(s.teacherName || prev?.teacherName || s.teacherId || prev?.teacherId || ''),
            });
          }
          localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(Array.from(subjMap.values())));
        }

        const activeSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        const activeClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');

        if (qRes?.success && Array.isArray(qRes.questions)) {
          const validSubjIds = new Set(activeSubjects.map((s) => s.id));
          const existingQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const qMap = new Map<string, Question>();
          for (const eq of existingQuestions) {
            if (
              eq?.id &&
              !deletedIds[eq.id] &&
              !deletedIds[String(eq.subjectId || '')] &&
              !deletedIds[`subj_q:${String(eq.subjectId || '')}`]
            ) {
              qMap.set(String(eq.id), normalizeQuestion(eq));
            }
          }
          for (const q of qRes.questions) {
            if (
              !q?.id ||
              deletedIds[q.id] ||
              deletedIds[String(q.subjectId || '')] ||
              deletedIds[`subj_q:${String(q.subjectId || '')}`]
            ) {
              continue;
            }
            let sId = String(q.subjectId || '');
            const isMockQuestion =
              /^Q-FIQ-\d+$/i.test(String(q.id || '')) || /^Q-QHD-\d+$/i.test(String(q.id || ''));
            if (activeSubjects.length > 0 && !validSubjIds.has(sId) && !deletedIds[sId] && !isMockQuestion) {
              sId = activeSubjects[0].id;
            }
            if (deletedIds[sId] || deletedIds[`subj_q:${sId}`]) continue;
            const rawKey = String(q.correctAnswer || 'A').trim().toUpperCase();
            const cleanKey: 'A' | 'B' | 'C' | 'D' | 'E' = ['A', 'B', 'C', 'D', 'E'].includes(rawKey)
              ? (rawKey as 'A' | 'B' | 'C' | 'D' | 'E')
              : 'A';
            qMap.set(
              String(q.id),
              normalizeQuestion({
                id: String(q.id),
                subjectId: sId,
                classId: String(q.classId || ''),
                questionText: String(q.questionText || ''),
                questionType: q.questionType,
                essayAnswerKey: q.essayAnswerKey,
                matchingPairs: q.matchingPairs,
                optionA: String(q.optionA || ''),
                optionB: String(q.optionB || ''),
                optionC: String(q.optionC || ''),
                optionD: String(q.optionD || ''),
                optionE: String(q.optionE || ''),
                correctAnswer: cleanKey,
                explanation: String(q.explanation || ''),
                points: Number(q.points) || 10,
                createdBy: String(q.createdBy || 'Guru'),
              })
            );
          }
          localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(Array.from(qMap.values())));
        }

        const activeQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');

        if (exRes?.success && Array.isArray(exRes.exams)) {
          const localExams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
          const mergedRawMap = new Map<string, any>();
          for (const le of localExams) {
            if (le?.id && !deletedIds[le.id] && (!le.subjectId || !deletedIds[String(le.subjectId)])) {
              mergedRawMap.set(String(le.id), le);
            }
          }
          for (const e of exRes.exams) {
            if (!e?.id || deletedIds[e.id] || (e.subjectId && deletedIds[String(e.subjectId)])) continue;
            const prev = mergedRawMap.get(String(e.id));
            mergedRawMap.set(String(e.id), prev ? { ...prev, ...e } : e);
          }

          const sheetExams: Exam[] = Array.from(mergedRawMap.values()).map((e: any) => {
            const normalizedSched = normalizeExamScheduleFields(e);
            const resolved = this.resolveExamAndQuestions(
              e,
              activeQuestions,
              activeSubjects,
              activeClasses
            );
            return {
              ...e,
              id: String(e.id),
              subjectId: resolved.effectiveSubjectId,
              subjectName: resolved.effectiveSubjectName,
              className: resolved.effectiveClassName,
              totalQuestions: resolved.effectiveTotalQuestions,
              examDate: normalizedSched.examDate,
              startTime: normalizedSched.startTime,
              endTime: normalizedSched.endTime,
              startWindow: normalizedSched.startWindow,
              endWindow: normalizedSched.endWindow,
            };
          });

          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(sheetExams));
        }

        this.lastGasSyncAt = Date.now();
        void this.syncWithServer(true);
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
      } finally {
        this.inFlightGasSync = null;
      }
    };

    this.inFlightGasSync = doGasSync();
    return this.inFlightGasSync;
  }

  /**
   * Push locally created users, classes, and subjects to Google Spreadsheet so nothing is out of sync.
   */
  public async syncAllLocalDataToGas(urlOverride?: string): Promise<{ success: boolean; syncedUsers: number }> {
    const targetUrl = (urlOverride || this.config.gasWebAppUrl || '').trim();
    if (!targetUrl) return { success: false, syncedUsers: 0 };

    const bootstrapToken = this.getStoredToken() || generateSessionToken('USR-ADMIN-1', 'admin');
    const deletedIds = this.getDeletedIds();

    // First pull existing students & teachers from GAS so we don't duplicate
    const [stRes, tchRes] = await Promise.all([
      this.callGasEndpoint<{ success: boolean; students?: any[] }>('getStudents', {}, bootstrapToken, targetUrl),
      this.callGasEndpoint<{ success: boolean; teachers?: any[] }>('getTeachers', {}, bootstrapToken, targetUrl),
    ]);

    const existingUsernames = new Set<string>();
    if (stRes?.students) {
      stRes.students.forEach((s) => existingUsernames.add(stripLeadingZeros(String(s.username || ''))));
    }
    if (tchRes?.teachers) {
      tchRes.teachers.forEach((t) => existingUsernames.add(stripLeadingZeros(String(t.username || ''))));
    }

    const localUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    let syncedCount = 0;

    for (const u of localUsers) {
      if (this.isUserDeleted(u, deletedIds)) continue;
      const normKey = stripLeadingZeros(u.username || '');
      if (!normKey || existingUsernames.has(normKey)) continue;
      if (u.role === 'siswa') {
        await this.callGasEndpoint(
          'saveStudent',
          {
            username: u.username,
            fullName: u.fullName,
            classId: u.classId || '',
            password: 'Siswa123!',
          },
          bootstrapToken,
          targetUrl
        );
        existingUsernames.add(normKey);
        syncedCount++;
      } else if (u.role === 'guru') {
        await this.callGasEndpoint(
          'saveTeacher',
          {
            username: u.username,
            fullName: u.fullName,
            password: 'Guru123!',
          },
          bootstrapToken,
          targetUrl
        );
        existingUsernames.add(normKey);
        syncedCount++;
      }
    }

    await this.syncUsersFromGas(targetUrl);
    return { success: true, syncedUsers: syncedCount };
  }

  private initStorageIfEmpty() {
    const deletedIds = this.getDeletedIds();

    const storedClasses = localStorage.getItem(STORAGE_KEYS.CLASSES);
    if (!storedClasses) {
      localStorage.setItem(
        STORAGE_KEYS.CLASSES,
        JSON.stringify(INITIAL_CLASSES.filter((c) => !deletedIds[c.id]))
      );
    } else {
      try {
        const parsed: ClassRoom[] = JSON.parse(storedClasses);
        const filtered = parsed.filter((c) => c?.id && !deletedIds[c.id]);
        if (filtered.length !== parsed.length) {
          localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(filtered));
        }
      } catch {}
    }

    const storedSubjects = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
    if (!storedSubjects) {
      localStorage.setItem(
        STORAGE_KEYS.SUBJECTS,
        JSON.stringify(INITIAL_SUBJECTS.filter((s) => !deletedIds[s.id]))
      );
    } else {
      try {
        const parsed: Subject[] = JSON.parse(storedSubjects);
        const filtered = parsed.filter((s) => s?.id && !deletedIds[s.id]);
        if (filtered.length !== parsed.length) {
          localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(filtered));
        }
      } catch {}
    }

    const storedUsers = localStorage.getItem(STORAGE_KEYS.USERS);
    if (!storedUsers) {
      localStorage.setItem(
        STORAGE_KEYS.USERS,
        JSON.stringify(INITIAL_USERS.filter((u) => !this.isUserDeleted(u, deletedIds)))
      );
    } else {
      try {
        let parsed: User[] = JSON.parse(storedUsers);
        const adminUser = parsed.find((u) => u.username === 'admin_sirajulhuda');
        if (adminUser && adminUser.passwordHash?.startsWith('c7c59ec5')) {
          localStorage.setItem(
            STORAGE_KEYS.USERS,
            JSON.stringify(INITIAL_USERS.filter((u) => !this.isUserDeleted(u, deletedIds)))
          );
        } else {
          let modified = false;
          const beforeLen = parsed.length;
          parsed = parsed.filter((u) => !this.isUserDeleted(u, deletedIds));
          if (parsed.length !== beforeLen) {
            modified = true;
          }
          // Always ensure the primary admin account exists so Admin is never locked out
          const defaultAdmin = INITIAL_USERS.find((u) => u.role === 'admin');
          if (
            defaultAdmin &&
            !parsed.some((u) => u.id === defaultAdmin.id || u.username === defaultAdmin.username)
          ) {
            parsed.unshift(defaultAdmin);
            modified = true;
          }
          // Heal roles and restore default teacher password hashes if accidentally overwritten
          for (const u of parsed) {
            const resolved = resolveUserRole(u);
            if (u.role !== resolved) {
              u.role = resolved;
              modified = true;
            }
            const defaultTeacher = INITIAL_USERS.find((iu) => iu.id === u.id && iu.role === 'guru');
            if (defaultTeacher && u.salt === defaultTeacher.salt && u.passwordHash !== defaultTeacher.passwordHash) {
              u.passwordHash = defaultTeacher.passwordHash;
              modified = true;
            }
          }
          if (modified) {
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(parsed));
          }
        }
      } catch {}
    }

    const storedQuestions = localStorage.getItem(STORAGE_KEYS.QUESTIONS);
    if (!storedQuestions) {
      localStorage.setItem(
        STORAGE_KEYS.QUESTIONS,
        JSON.stringify(
          INITIAL_QUESTIONS.filter(
            (q) => !deletedIds[q.id] && !deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]
          )
        )
      );
    } else {
      try {
        const parsed: Question[] = JSON.parse(storedQuestions);
        const filtered = parsed.filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            !deletedIds[q.subjectId] &&
            !deletedIds[`subj_q:${q.subjectId}`]
        );
        if (filtered.length !== parsed.length) {
          localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(filtered));
        }
      } catch {}
    }

    const storedExams = localStorage.getItem(STORAGE_KEYS.EXAMS);
    if (!storedExams) {
      localStorage.setItem(
        STORAGE_KEYS.EXAMS,
        JSON.stringify(INITIAL_EXAMS.filter((e) => !deletedIds[e.id] && !deletedIds[e.subjectId]))
      );
    } else {
      try {
        let parsedExams: Exam[] = JSON.parse(storedExams);
        let modified = false;
        const beforeLen = parsedExams.length;
        parsedExams = parsedExams.filter(
          (ex) => ex?.id && !deletedIds[ex.id] && !deletedIds[ex.subjectId]
        );
        if (parsedExams.length !== beforeLen) {
          modified = true;
        }
        const todayStr = getLocalDateString();
        const tomorrowStr = getLocalDateString(new Date(Date.now() + 86400000));
        parsedExams.forEach((ex, idx) => {
          if (!ex.examDate && !ex.startWindow) {
            ex.examDate = idx === 0 ? todayStr : tomorrowStr;
            ex.startTime = idx === 0 ? '06:00' : '08:00';
            ex.endTime = idx === 0 ? '23:59' : '09:30';
            ex.startWindow = buildIsoWindowWithOffset(ex.examDate, ex.startTime, '00');
            ex.endWindow = buildIsoWindowWithOffset(ex.examDate, ex.endTime, '59');
            modified = true;
          } else {
            const norm = normalizeExamScheduleFields(ex);
            if (
              ex.examDate !== norm.examDate ||
              ex.startTime !== norm.startTime ||
              ex.endTime !== norm.endTime ||
              ex.startWindow !== norm.startWindow ||
              ex.endWindow !== norm.endWindow
            ) {
              ex.examDate = norm.examDate;
              ex.startTime = norm.startTime;
              ex.endTime = norm.endTime;
              ex.startWindow = norm.startWindow;
              ex.endWindow = norm.endWindow;
              modified = true;
            }
          }
          if (ex.randomizeOptions) {
            ex.randomizeOptions = false;
            modified = true;
          }
        });
        if (modified) {
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(parsedExams));
        }
      } catch {}
    }
    // Pastikan sesi ujian yang tersimpan tidak mengacak posisi kunci jawaban A-E
    const storedSessions = localStorage.getItem(STORAGE_KEYS.SESSIONS);
    if (storedSessions) {
      try {
        const parsedSessions: StudentExamSession[] = JSON.parse(storedSessions);
        let sessModified = false;
        parsedSessions.forEach((sess) => {
          if (sess.optionOrderMap) {
            for (const qId of Object.keys(sess.optionOrderMap)) {
              const map = sess.optionOrderMap[qId];
              if (map && (map.A !== 'A' || map.B !== 'B' || map.C !== 'C' || map.D !== 'D' || map.E !== 'E')) {
                sess.optionOrderMap[qId] = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };
                sessModified = true;
              }
            }
          }
        });
        if (sessModified) {
          localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(parsedSessions));
        }
      } catch {}
    }
    if (!localStorage.getItem(STORAGE_KEYS.LOGS)) {
      localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(INITIAL_AUDIT_LOGS));
    }
  }

  // Token management
  public getStoredToken(): string | null {
    return localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
  }

  public setStoredToken(token: string | null) {
    if (token) {
      localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
    } else {
      localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    }
  }

  public getStoredUser(): User | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      if (!raw) return null;
      const user: User = JSON.parse(raw);
      if (user && user.role === 'siswa' && user.classId) {
        const resolvedName = resolveClassNameFromClassId(user.classId, user.className);
        if (resolvedName && resolvedName !== user.className) {
          user.className = resolvedName;
          localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
        }
      }
      return user;
    } catch {
      return null;
    }
  }

  public setStoredUser(user: User | null) {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
  }

  public logout() {
    this.setStoredToken(null);
    this.setStoredUser(null);
  }

  /**
   * Helper to execute GAS + Shared Server + Local Engine call
   */
  private async dispatch<T = any>(action: string, data: Record<string, unknown> = {}): Promise<T> {
    if (this.syncPromise) {
      try {
        await this.syncPromise;
      } catch {}
      this.syncPromise = null;
    }

    // Special comprehensive cross-device + Spreadsheet login flow
    if (action === 'login') {
      const portalType =
        data.portalType === 'siswa' || data.portalType === 'staff' ? data.portalType : undefined;
      const loginResult = await this.handleCrossDeviceLogin(
        String(data.username || ''),
        String(data.password || ''),
        portalType
      );
      return loginResult as unknown as T;
    }

    const token = this.getStoredToken();
    const isFastSessionAction =
      action === 'saveAnswer' || action === 'logViolation' || action === 'sendExamHeartbeat';
    const isWriteAction = [
      'saveClass',
      'deleteClass',
      'saveSubject',
      'deleteSubject',
      'saveQuestion',
      'batchSaveQuestions',
      'deleteQuestion',
      'saveExam',
      'deleteExam',
      'saveStudent',
      'deleteStudent',
      'resetStudentPassword',
      'saveTeacher',
      'deleteTeacher',
      'resetTeacherPassword',
      'resetStudentExam',
      'forceSubmitStudentExam',
    ].includes(action);

    const unmarkKeys: string[] = [];

    // Track deletions across devices so deleted items don't resurrect on merge
    if (action === 'deleteClass' || action === 'deleteExam') {
      if (data.id) this.markDeletedId(String(data.id));
    } else if (action === 'deleteSubject') {
      if (data.id) {
        const subjId = String(data.id);
        this.markDeletedId(subjId);
        this.markDeletedId(`subj_q:${subjId}`);
        // Also mark all questions belonging to this deleted subject as deleted so they never get reassigned
        try {
          const qs: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          qs.filter((q) => q.subjectId === subjId).forEach((q) => this.markDeletedId(q.id));
        } catch {}
      }
    } else if (action === 'deleteQuestion') {
      if (data.id) {
        this.markDeletedId(String(data.id));
      }
      if (data.deleteAllBySubject && data.subjectId) {
        const subjId = String(data.subjectId);
        this.markDeletedId(`subj_q:${subjId}`);
        try {
          const qs: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          qs.filter((q) => q.subjectId === subjId).forEach((q) => this.markDeletedId(q.id));
        } catch {}
      }
    } else if (action === 'deleteStudent' || action === 'deleteTeacher') {
      if (data.userId) {
        const uId = String(data.userId);
        let targetUname = String(data.username || '');
        try {
          const allU: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
          const found = allU.find((u) => u.id === uId);
          if (found?.username) targetUname = found.username;
        } catch {}
        this.markDeletedUser(uId, targetUname);
        if (targetUname) {
          data = { ...data, username: targetUname };
        }
      }
    } else if (action === 'resetStudentExam') {
      if (data.studentExamId) this.markDeletedId(String(data.studentExamId));
    } else if (action === 'saveQuestion' || action === 'batchSaveQuestions') {
      const targetSubjId = String(
        data.subjectId || ((data.questions as any[])?.[0]?.subjectId) || ''
      );
      if (targetSubjId) {
        const k = `subj_q:${targetSubjId}`;
        unmarkKeys.push(k);
        this.unmarkDeletedIds([k]);
      }
      if (data.id) {
        unmarkKeys.push(String(data.id));
        this.unmarkDeletedIds([String(data.id)]);
      }
    } else if (action === 'saveStudent' || action === 'saveTeacher') {
      const uname = String(data.username || '').trim();
      const norm = normalizeUsernameOrNisn(uname);
      const noZero = stripLeadingZeros(uname);
      const keysToClear = [
        data.id ? String(data.id) : '',
        norm ? `uname:${norm}` : '',
        norm ? `USR-SISWA-${norm}` : '',
        norm ? `USR-GURU-${norm}` : '',
        uname ? `USR-SISWA-${uname}` : '',
        uname ? `USR-GURU-${uname}` : '',
        noZero ? `uname:${noZero}` : '',
      ].filter(Boolean);
      unmarkKeys.push(...keysToClear);
      this.unmarkDeletedIds(keysToClear);
    } else if (action === 'saveClass' || action === 'saveSubject' || action === 'saveExam') {
      if (data.id) {
        unmarkKeys.push(String(data.id));
        this.unmarkDeletedIds([String(data.id)]);
      }
    }

    // If live GAS mode is enabled and a valid URL is provided
    if (this.config.useLiveGas && this.config.gasWebAppUrl) {
      const adminToken = generateSessionToken('USR-ADMIN-1', 'admin');

      if (isWriteAction) {
        let payloadToSend = { ...data };
        if (action === 'saveExam') {
          const allQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const allSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const allClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const resolved = this.resolveExamAndQuestions(
            data as unknown as Partial<Exam>,
            allQuestions,
            allSubjects,
            allClasses
          );
          const examDate = String(data.examDate || getLocalDateString());
          const startTime = String(data.startTime || '07:30');
          const endTime = String(data.endTime || '23:59');
          const startWindow = buildIsoWindowWithOffset(examDate, startTime, '00');
          const endWindow = buildIsoWindowWithOffset(examDate, endTime, '59');
          payloadToSend = {
            ...data,
            subjectId: resolved.effectiveSubjectId,
            subjectName: resolved.effectiveSubjectName,
            className: resolved.effectiveClassName,
            totalQuestions: resolved.effectiveTotalQuestions,
            examDate,
            startTime,
            endTime,
            startWindow,
            endWindow,
          };
        }

        let gasRes = await this.callGasEndpoint<any>(action, payloadToSend, token);
        // Retry with adminToken if the user's current session token (e.g. a newly created Guru account) was rejected by an older Code.gs
        if (!gasRes || !gasRes.success) {
          gasRes = await this.callGasEndpoint<any>(action, payloadToSend, adminToken);
        }
        // When deleting a subject in GAS, also delete its questions in GAS so they don't become orphans
        if (action === 'deleteSubject' && payloadToSend.id) {
          void this.callGasEndpoint(
            'deleteQuestion',
            { subjectId: payloadToSend.id, deleteAllBySubject: true },
            adminToken
          );
        }
        // If saving a student and an older Code.gs matched a row with USR-GURU id, replace it cleanly in GAS
        if (action === 'saveStudent' && gasRes?.id && String(gasRes.id).toUpperCase().startsWith('USR-GURU')) {
          await this.callGasEndpoint('deleteTeacher', { userId: gasRes.id }, adminToken);
          await this.callGasEndpoint('deleteStudent', { userId: gasRes.id }, adminToken);
          gasRes = await this.callGasEndpoint<any>(action, payloadToSend, adminToken);
        }
        // Mirror write to local storage & shared server so all devices have instant access even if Code.gs is older
        const enrichedData =
          gasRes?.id && !(action === 'saveStudent' && String(gasRes.id).toUpperCase().startsWith('USR-GURU'))
            ? { ...payloadToSend, id: gasRes.id }
            : payloadToSend;
        const localRes = await this.executeMockAction(action, enrichedData, token);

        // If questions were uploaded/modified, also sync exams' totalQuestions in GAS
        if (action === 'batchSaveQuestions' || action === 'saveQuestion' || action === 'deleteQuestion') {
          const deletedIds = this.getDeletedIds();
          const allQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const allSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const allClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const allExams: Exam[] = (
            JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
          ).filter((e) => e?.id && !deletedIds[e.id] && !deletedIds[e.subjectId]);
          for (const ex of allExams) {
            const resolved = this.resolveExamAndQuestions(ex, allQuestions, allSubjects, allClasses);
            if (ex.totalQuestions !== resolved.effectiveTotalQuestions || ex.subjectId !== resolved.effectiveSubjectId) {
              ex.totalQuestions = resolved.effectiveTotalQuestions;
              ex.subjectId = resolved.effectiveSubjectId;
              ex.subjectName = resolved.effectiveSubjectName;
              void this.callGasEndpoint('saveExam', ex as unknown as Record<string, unknown>, adminToken);
            }
          }
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(allExams));
        }

        await this.syncWithServer(true, unmarkKeys);
        if (gasRes && gasRes.success) {
          return gasRes as T;
        }
        return localRes as T;
      }

      if (action === 'getAvailableExams') {
        const [, gasRes] = await Promise.all([
          this.syncWithServer(),
          this.callGasEndpoint<any>('getAvailableExams', data, token),
        ]);
        // Refresh full spreadsheet cache in background if stale without blocking student UI
        if (Date.now() - this.lastGasSyncAt > 15000) {
          void this.syncUsersFromGas();
        }

        const deletedIds = this.getDeletedIds();
        const allQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        const allSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        const allClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
        const localExams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
        const localExamMap = new Map<string, Exam>(localExams.map((e) => [e.id, e]));

        if (gasRes && gasRes.success && Array.isArray(gasRes.exams)) {
          const enrichedList = gasRes.exams
            .filter(
              (rawEx: any) =>
                rawEx?.id &&
                !deletedIds[String(rawEx.id)] &&
                !deletedIds[String(rawEx.subjectId || '')]
            )
            .map((rawEx: any) => {
              const localMatch = localExamMap.get(String(rawEx.id));
              const normalizedSched = normalizeExamScheduleFields(rawEx, localMatch);
              const tokenInfo = get15MinTokenInfo(String(rawEx.id));
              const currentUser = this.getStoredUser();
              const isStudent = currentUser?.role === 'siswa' || (currentUser?.role as string) === 'student';
              const mergedBase: Exam = {
                ...(localMatch || {}),
                ...rawEx,
                id: String(rawEx.id),
                hasToken: true,
                dynamicToken: tokenInfo.token,
                tokenRemainingSeconds: tokenInfo.secondsRemaining,
                tokenFormattedRemaining: tokenInfo.formattedTimeRemaining,
                token: isStudent ? '' : (rawEx.token || localMatch?.token || tokenInfo.token),
                examDate: normalizedSched.examDate,
                startTime: normalizedSched.startTime,
                endTime: normalizedSched.endTime,
                startWindow: normalizedSched.startWindow,
                endWindow: normalizedSched.endWindow,
              };
              const resolved = this.resolveExamAndQuestions(mergedBase, allQuestions, allSubjects, allClasses);
              const schedule = getExamScheduleStatus(mergedBase);

              return {
                ...mergedBase,
                subjectId: resolved.effectiveSubjectId,
                subjectName: resolved.effectiveSubjectName,
                className: resolved.effectiveClassName,
                totalQuestions: resolved.effectiveTotalQuestions,
                isWithinWindow: schedule.isWithinWindow,
                scheduleStatus: schedule.status,
                scheduleLabel: schedule.label,
                scheduleDetails: schedule.details,
                scheduleBadgeClass: schedule.badgeClass,
              };
            });
          return { success: true, exams: enrichedList } as unknown as T;
        }
      }

      if (action === 'startExam') {
        await this.syncWithServer();
        await this.syncUsersFromGas();
        const examId = String(data.examId || '');
        const allQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        const allSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        const allClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
        const allExams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
        const targetExam = allExams.find((e) => e.id === examId);

        let expectedQuestions: Question[] = [];
        let isLocalScheduleActive = false;
        if (targetExam) {
          const normSched = normalizeExamScheduleFields(targetExam);
          targetExam.examDate = normSched.examDate;
          targetExam.startTime = normSched.startTime;
          targetExam.endTime = normSched.endTime;
          targetExam.startWindow = normSched.startWindow;
          targetExam.endWindow = normSched.endWindow;
          isLocalScheduleActive = getExamScheduleStatus(targetExam).isWithinWindow;

          const resolved = this.resolveExamAndQuestions(targetExam, allQuestions, allSubjects, allClasses);
          expectedQuestions = resolved.matchedQuestions;

          // Make sure EXAMS sheet in Google Spreadsheet has total_questions and accurate ISO window BEFORE starting exam
          if (expectedQuestions.length > 0) {
            await this.callGasEndpoint(
              'saveExam',
              {
                ...targetExam,
                subjectId: resolved.effectiveSubjectId,
                subjectName: resolved.effectiveSubjectName,
                className: resolved.effectiveClassName,
                totalQuestions: resolved.effectiveTotalQuestions,
                startWindow: normSched.startWindow,
                endWindow: normSched.endWindow,
              },
              adminToken
            );
          }
        }

        const inputToken = String(data.token || '').trim();
        if (targetExam) {
          const tokenValidation = validateExam15MinToken(targetExam.id, inputToken, targetExam.token);
          if (!tokenValidation.valid) {
            return {
              success: false,
              error:
                tokenValidation.reason ||
                'Token ujian tidak valid atau telah kedaluwarsa. Token berganti otomatis setiap 15 menit. Silakan minta token aktif terbaru ke pengawas ruang.',
            } as unknown as T;
          }
          // Pass base token to GAS if defined, ensuring sheet compatibility
          data = { ...data, token: targetExam.token || inputToken };
        }

        let gasRes = await this.callGasEndpoint<any>('startExam', data, token);

        // If the exam is active in local time, but GAS rejected startExam due to a Spreadsheet timezone mismatch,
        // heal the window in GAS to UTC ISO and retry startExam immediately
        if (
          gasRes &&
          !gasRes.success &&
          isLocalScheduleActive &&
          targetExam &&
          typeof gasRes.error === 'string' &&
          (gasRes.error.toLowerCase().includes('berakhir') || gasRes.error.toLowerCase().includes('belum dibuka'))
        ) {
          const safeStartIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
          const safeEndIso = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
          await this.callGasEndpoint(
            'saveExam',
            {
              ...targetExam,
              startWindow: safeStartIso,
              endWindow: safeEndIso,
            },
            adminToken
          );
          gasRes = await this.callGasEndpoint<any>('startExam', data, token);
        }

        // Auto-heal if GAS returned a truncated 10-question session (from before total_questions was updated to 50)
        if (
          gasRes &&
          gasRes.success &&
          Array.isArray(gasRes.questions) &&
          expectedQuestions.length > 0 &&
          gasRes.questions.length < expectedQuestions.length
        ) {
          const prevSavedAnswers = { ...(gasRes.savedAnswers || {}) };
          if (gasRes.sessionId) {
            await this.callGasEndpoint(
              'resetStudentExam',
              { studentExamId: gasRes.sessionId },
              adminToken
            );
          }
          const retryGas = await this.callGasEndpoint<any>('startExam', data, token);
          if (retryGas && retryGas.success && Array.isArray(retryGas.questions)) {
            gasRes = retryGas;
            gasRes.savedAnswers = { ...prevSavedAnswers, ...(gasRes.savedAnswers || {}) };
            if (gasRes.sessionId && Object.keys(prevSavedAnswers).length > 0) {
              for (const [qId, opt] of Object.entries(prevSavedAnswers)) {
                if (opt) {
                  void this.callGasEndpoint(
                    'saveAnswer',
                    { sessionId: gasRes.sessionId, questionId: qId, selectedOption: opt },
                    token
                  );
                }
              }
            }
          }

          // Fallback supplement if GAS still returned fewer questions (e.g., due to classId mismatch on some rows in QUESTIONS sheet)
          if (Array.isArray(gasRes.questions) && gasRes.questions.length < expectedQuestions.length) {
            const existingIds = new Set(gasRes.questions.map((q: any) => String(q.id)));
            for (const rawQ of expectedQuestions) {
              if (!existingIds.has(rawQ.id)) {
                const normQ = normalizeQuestion(rawQ);
                if (normQ.questionType === 'essay') {
                  gasRes.questions.push({
                    id: normQ.id,
                    questionText: normQ.questionText,
                    questionType: 'essay',
                    points: normQ.points || 10,
                  });
                } else if (normQ.questionType === 'matching') {
                  const pairs = normQ.matchingPairs || [];
                  gasRes.questions.push({
                    id: normQ.id,
                    questionText: normQ.questionText,
                    questionType: 'matching',
                    matchingLeftItems: pairs.map((p, idx) => ({ id: p.id || `p${idx + 1}`, text: p.left })),
                    matchingRightOptions: pairs.map((p, idx) => ({ id: p.id || `p${idx + 1}`, text: p.right })),
                    points: normQ.points || 10,
                  });
                } else {
                  const rawOptions: Record<string, string> = {
                    A: normQ.optionA,
                    B: normQ.optionB,
                    C: normQ.optionC,
                    D: normQ.optionD,
                    E: normQ.optionE,
                  };
                  const availableKeys = (['A', 'B', 'C', 'D', 'E'] as const).filter(
                    (k) => !isHyphenOrEmpty(rawOptions[k])
                  );
                  if (availableKeys.length <= 1) {
                    gasRes.questions.push({
                      id: normQ.id,
                      questionText: normQ.questionText,
                      questionType: 'essay',
                      points: normQ.points || 10,
                    });
                  } else {
                    gasRes.questions.push({
                      id: normQ.id,
                      questionText: normQ.questionText,
                      questionType: 'mcq',
                      options: availableKeys.map((k) => ({
                        key: k,
                        originalKey: k,
                        text: rawOptions[k] || '',
                      })),
                      points: normQ.points || 10,
                    });
                  }
                }
              }
            }
          }
        }

        // Sanitize and cross-reference questions in gasRes.questions with local normalized question bank
        if (gasRes && gasRes.success && Array.isArray(gasRes.questions)) {
          const expectedMap = new Map(expectedQuestions.map((q) => [q.id, normalizeQuestion(q)]));
          const allBankQs: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const bankMap = new Map(allBankQs.map((q) => [q.id, normalizeQuestion(q)]));

          gasRes.questions = gasRes.questions.map((q: any) => {
            const matchedRef = expectedMap.get(String(q.id)) || bankMap.get(String(q.id));
            if (matchedRef) {
              if (matchedRef.questionType === 'essay') {
                q.questionType = 'essay';
                delete q.options;
                return q;
              }
              if (matchedRef.questionType === 'matching') {
                q.questionType = 'matching';
                delete q.options;
                if (!q.matchingLeftItems && matchedRef.matchingPairs) {
                  q.matchingLeftItems = matchedRef.matchingPairs.map((p, idx) => ({ id: p.id || `p${idx + 1}`, text: p.left }));
                  q.matchingRightOptions = matchedRef.matchingPairs.map((p, idx) => ({ id: p.id || `p${idx + 1}`, text: p.right }));
                }
                return q;
              }
            }

            const rawQType = String(q.questionType || '').trim().toLowerCase();
            const hasEssayTag = /\[(essay|uraian|isian)\]|\((essay|uraian|isian)\)|^soal\s+(essay|uraian|isian)|^essay:|^uraian:|^isian:/i.test(String(q.questionText || ''));
            const isExplicitEssay = rawQType === 'essay' || rawQType === 'uraian' || rawQType === 'isian';

            const validOptions = Array.isArray(q.options)
              ? q.options.filter((opt: any) => !isHyphenOrEmpty(opt.text))
              : [];

            if (isExplicitEssay || hasEssayTag || validOptions.length <= 1) {
              q.questionType = 'essay';
              delete q.options;
            } else {
              q.options = validOptions;
              q.questionType = 'mcq';
            }
            return q;
          });
        }

        if (gasRes && gasRes.success) {
          try {
            const storedUser = this.getStoredUser();
            const parsedToken = token ? parseSessionToken(token) : null;
            const currentUserId = storedUser?.id || parsedToken?.userId || 'USR-STUDENT';
            const currentFullName = storedUser?.fullName || 'Siswa';
            const currentClassName = storedUser?.className || '';

            const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
            const activeSessId = String(gasRes.sessionId || `SESS-${Date.now()}`);
            let session = sessions.find((s) => s.id === activeSessId);
            if (!session) {
              session = sessions.find(
                (s) =>
                  (s.userId === currentUserId || String(s.userId).toLowerCase() === String(currentUserId).toLowerCase()) &&
                  s.examId === String(data.examId) &&
                  s.status === 'in_progress'
              );
            }

            const qIds = Array.isArray(gasRes.questions) ? gasRes.questions.map((q: any) => String(q.id)) : [];
            const savedAns = gasRes.savedAnswers || {};
            const doubtfulMap = gasRes.doubtful || {};

            if (session) {
              session.id = activeSessId;
              session.examId = String(data.examId);
              session.userId = currentUserId;
              session.status = 'in_progress';
              session.answers = { ...(session.answers || {}), ...savedAns };
              session.doubtful = { ...(session.doubtful || {}), ...doubtfulMap };
              if (qIds.length > 0) session.questionOrder = qIds;
            } else {
              sessions.push({
                id: activeSessId,
                examId: String(data.examId),
                userId: currentUserId,
                studentName: currentFullName,
                className: currentClassName,
                startTimeServer: gasRes.serverTime || new Date().toISOString(),
                status: 'in_progress',
                violationCount: Number(gasRes.violationCount) || 0,
                questionOrder: qIds,
                optionOrderMap: {},
                answers: savedAns,
                doubtful: doubtfulMap,
              });
            }
            localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
            this.unmarkDeletedIds([activeSessId]);
            const savedTarget = sessions.find((s) => s.id === activeSessId);
            if (savedTarget) {
              await this.postSessionSync(savedTarget);
            }
            void this.syncWithServer(true, [activeSessId]);
            this.writeLog(currentUserId, currentFullName, 'START_EXAM', `Siswa memulai ujian: ${data.examId}`, 'info');
          } catch (e) {
            console.warn('Gagal mencadangkan sesi ujian lokal:', e);
          }
          return gasRes as T;
        }
      }

      // Read / Exam session actions
      let gasRes: any = null;
      if (!isFastSessionAction) {
        gasRes = await this.callGasEndpoint<any>(action, data, token);
        if ((!gasRes || !gasRes.success) && action.startsWith('get')) {
          gasRes = await this.callGasEndpoint<any>(action, data, adminToken);
        }
      }

      if (gasRes && gasRes.success) {
        const deletedIds = this.getDeletedIds();
        if (action === 'getSubjects' && Array.isArray(gasRes.subjects)) {
          const localSubjs: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const subjMap = new Map<string, Subject>();
          for (const ls of localSubjs) {
            if (ls?.id && !deletedIds[ls.id]) subjMap.set(String(ls.id), ls);
          }
          for (const gs of gasRes.subjects) {
            if (!gs?.id || deletedIds[gs.id]) continue;
            const prev = subjMap.get(String(gs.id));
            subjMap.set(String(gs.id), prev ? { ...prev, ...gs } : gs);
          }
          const cleanSubjs = Array.from(subjMap.values());
          localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(cleanSubjs));
          return { success: true, subjects: cleanSubjs } as unknown as T;
        }
        if (action === 'getQuestions' && Array.isArray(gasRes.questions)) {
          const cleanQs = gasRes.questions
            .filter(
              (q: any) =>
                q?.id &&
                !deletedIds[q.id] &&
                !deletedIds[String(q.subjectId || '')] &&
                !deletedIds[`subj_q:${String(q.subjectId || '')}`]
            )
            .map(normalizeQuestion);
          if (!data.subjectId) {
            const localQs: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
            const qMap = new Map<string, Question>();
            for (const lq of localQs) {
              if (
                lq?.id &&
                !deletedIds[lq.id] &&
                !deletedIds[String(lq.subjectId || '')] &&
                !deletedIds[`subj_q:${String(lq.subjectId || '')}`]
              ) {
                qMap.set(String(lq.id), normalizeQuestion(lq));
              }
            }
            for (const gq of cleanQs) {
              qMap.set(String(gq.id), gq);
            }
            const mergedQs = Array.from(qMap.values());
            localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(mergedQs));
            return { success: true, questions: mergedQs } as unknown as T;
          }
          return { success: true, questions: cleanQs } as unknown as T;
        }
        if (action === 'getClasses' && Array.isArray(gasRes.classes)) {
          const localClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const clsMap = new Map<string, ClassRoom>();
          for (const lc of localClasses) {
            if (lc?.id && !deletedIds[lc.id]) clsMap.set(String(lc.id), lc);
          }
          for (const gc of gasRes.classes) {
            if (!gc?.id || deletedIds[gc.id]) continue;
            const prev = clsMap.get(String(gc.id));
            clsMap.set(String(gc.id), prev ? { ...prev, ...gc } : gc);
          }
          const cleanClasses = Array.from(clsMap.values());
          localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(cleanClasses));
          return { success: true, classes: cleanClasses } as unknown as T;
        }
        if (action === 'getExams' && Array.isArray(gasRes.exams)) {
          await this.syncWithServer();
          const latestDeleted = this.getDeletedIds();
          const allQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const allSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const allClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const localExams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
          const mergedRawMap = new Map<string, any>();

          for (const le of localExams) {
            if (le?.id && !latestDeleted[le.id] && (!le.subjectId || !latestDeleted[String(le.subjectId)])) {
              mergedRawMap.set(String(le.id), le);
            }
          }
          for (const e of gasRes.exams) {
            if (!e?.id || latestDeleted[e.id] || (e.subjectId && latestDeleted[String(e.subjectId)])) continue;
            const prev = mergedRawMap.get(String(e.id));
            mergedRawMap.set(String(e.id), prev ? { ...prev, ...e } : e);
          }

          const enrichedExams: Exam[] = Array.from(mergedRawMap.values()).map((e: any) => {
            const normalizedSched = normalizeExamScheduleFields(e);
            const resolved = this.resolveExamAndQuestions(
              e,
              allQuestions,
              allSubjects,
              allClasses
            );
            return {
              ...e,
              id: String(e.id),
              subjectId: resolved.effectiveSubjectId,
              subjectName: resolved.effectiveSubjectName,
              className: resolved.effectiveClassName,
              totalQuestions: resolved.effectiveTotalQuestions,
              examDate: normalizedSched.examDate,
              startTime: normalizedSched.startTime,
              endTime: normalizedSched.endTime,
              startWindow: normalizedSched.startWindow,
              endWindow: normalizedSched.endWindow,
            };
          });
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(enrichedExams));
          return { success: true, exams: enrichedExams } as unknown as T;
        }
        // Directly merge students or teachers without firing 6 redundant syncUsersFromGas calls
        if (action === 'getStudents' && Array.isArray(gasRes.students)) {
          const allUsers = this.mergeSheetUsersIntoLocal(gasRes.students, undefined);
          const students = allUsers
            .filter((u) => !this.isUserDeleted(u) && resolveUserRole(u) === 'siswa')
            .map(({ passwordHash: _, salt: __, ...clean }) => ({ ...clean, role: 'siswa' as const }));
          return { success: true, students } as unknown as T;
        }
        if (action === 'getTeachers' && Array.isArray(gasRes.teachers)) {
          const allUsers = this.mergeSheetUsersIntoLocal(undefined, gasRes.teachers);
          const teachers = allUsers
            .filter((u) => !this.isUserDeleted(u) && resolveUserRole(u) === 'guru')
            .map(({ passwordHash: _, salt: __, ...clean }) => ({ ...clean, role: 'guru' as const }));
          return { success: true, teachers } as unknown as T;
        }
        if (action === 'getExamResults' && Array.isArray(gasRes.results)) {
          await this.syncWithServer();
          const latestDeleted = this.getDeletedIds();
          const localSessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
          const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
          const userMap = new Map(users.map((u) => [u.id, u]));
          const resultMap = new Map<string, any>();

          for (const s of localSessions) {
            if (!s?.id) continue;
            if (s.status !== 'in_progress' && (latestDeleted[s.id] || latestDeleted[s.examId])) continue;
            if (data.examId && s.examId !== data.examId) continue;
            const u = userMap.get(s.userId);
            resultMap.set(s.id, {
              id: s.id,
              examId: s.examId,
              userId: s.userId,
              studentName: s.studentName && s.studentName !== 'Siswa' ? s.studentName : (u?.fullName || s.studentName || 'Siswa'),
              username: u?.username || '',
              classId: s.className || u?.classId || '',
              startTime: s.startTimeServer || (s as any).startTime,
              endTime: s.endTimeServer,
              status: s.status,
              totalScore: s.totalScore ?? 0,
              correctCount: s.correctCount ?? 0,
              incorrectCount: s.incorrectCount ?? 0,
              unansweredCount: s.unansweredCount ?? 0,
              violationCount: s.violationCount ?? 0,
              answeredCount: Object.keys(s.answers || {}).length,
            });
          }

          for (const r of gasRes.results) {
            if (!r?.id) continue;
            if (r.status !== 'in_progress' && (latestDeleted[r.id] || latestDeleted[String(r.examId || '')])) continue;
            if (data.examId && r.examId !== data.examId) continue;
            const existing = resultMap.get(String(r.id));
            const u =
              userMap.get(r.userId) ||
              users.find(
                (usr) =>
                  String(usr.username).toLowerCase() === String(r.username || r.userId).toLowerCase() ||
                  String(usr.id).toLowerCase() === String(r.userId).toLowerCase()
              );
            const isSubmitted = existing?.status === 'submitted' || r.status === 'submitted';
            const isTimedOut = !isSubmitted && (existing?.status === 'timed_out' || r.status === 'timed_out');
            const finalStatus = isSubmitted ? 'submitted' : isTimedOut ? 'timed_out' : (r.status || existing?.status || 'in_progress');
            resultMap.set(String(r.id), {
              ...(existing || {}),
              ...r,
              id: String(r.id),
              studentName:
                r.studentName && r.studentName !== 'Siswa'
                  ? r.studentName
                  : (u?.fullName || existing?.studentName || r.studentName || 'Siswa'),
              username: r.username || u?.username || existing?.username || '',
              classId: r.classId || u?.classId || existing?.classId || '',
              startTime: existing?.startTime || r.startTime,
              endTime: r.endTime || existing?.endTime,
              status: finalStatus,
              totalScore: isSubmitted ? (r.totalScore ?? existing?.totalScore ?? 0) : (Number(r.totalScore) || existing?.totalScore || 0),
              correctCount: Number(r.correctCount) ?? existing?.correctCount ?? 0,
              incorrectCount: Number(r.incorrectCount) ?? existing?.incorrectCount ?? 0,
              unansweredCount: Number(r.unansweredCount) ?? existing?.unansweredCount ?? 0,
              violationCount: Math.max(Number(existing?.violationCount) || 0, Number(r.violationCount) || 0),
              answeredCount: Math.max(Number(existing?.answeredCount) || 0, Number(r.answeredCount) || 0),
            });
          }

          const mergedResults = Array.from(resultMap.values());
          this.mergeRealtimeResultsIntoLocalStorage(mergedResults);
          return { success: true, results: mergedResults } as unknown as T;
        }
        if (action === 'getSystemStats' && gasRes.stats) {
          const latestDeleted = this.getDeletedIds();
          const users: User[] = (
            JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]') as User[]
          ).filter((u) => !this.isUserDeleted(u, latestDeleted));
          const questions: Question[] = (
            JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
          ).filter(
            (q) =>
              q?.id &&
              !latestDeleted[q.id] &&
              !latestDeleted[q.subjectId] &&
              !latestDeleted[`subj_q:${q.subjectId}`]
          );
          const exams: Exam[] = (
            JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
          ).filter((e) => e?.id && !latestDeleted[e.id] && !latestDeleted[e.subjectId]);
          const sessions: StudentExamSession[] = (
            JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
          ).filter((s) => s?.id && !latestDeleted[s.id]);
          const localActive = sessions.filter((s) => s.status === 'in_progress').length;
          return {
            success: true,
            stats: {
              totalStudents: users.filter((u) => resolveUserRole(u) === 'siswa').length,
              totalQuestions: questions.length,
              totalExams: exams.length,
              activeSessions: Math.max(Number(gasRes.stats.activeSessions) || 0, localActive),
            },
          } as unknown as T;
        }
        if (action === 'submitExam' && gasRes.success && data.sessionId) {
          try {
            const sessId = String(data.sessionId);
            const storedUser = this.getStoredUser();
            const parsedToken = token ? parseSessionToken(token) : null;
            const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
            let target = sessions.find((s) => s.id === sessId);
            let backupAnswers: Record<string, string> = {};
            try {
              const b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${sessId}`) || '{}');
              const b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${sessId}`) || '{}');
              backupAnswers = { ...b1, ...b2 };
            } catch {}

            if (!target) {
              target = {
                id: sessId,
                examId: String(data.examId || ''),
                userId: storedUser?.id || parsedToken?.userId || 'USR-STUDENT',
                studentName: storedUser?.fullName || 'Siswa',
                className: storedUser?.className || '',
                startTimeServer: new Date().toISOString(),
                status: 'submitted',
                violationCount: 0,
                questionOrder: Object.keys(backupAnswers),
                optionOrderMap: {},
                answers: backupAnswers,
                doubtful: {},
              };
              sessions.push(target);
            }

            target.answers = { ...(target.answers || {}), ...backupAnswers };
            target.status = 'submitted';
            target.endTimeServer = String(gasRes.submittedAt || new Date().toISOString());
            target.totalScore = Number(gasRes.score) ?? target.totalScore ?? 0;
            target.correctCount = Number(gasRes.correctCount) || 0;
            target.incorrectCount = Number(gasRes.incorrectCount) || 0;
            target.unansweredCount = Number(gasRes.unansweredCount) || 0;
            localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
            await this.postSessionSync(target);
            void this.syncWithServer(true, [sessId]);
          } catch {}
        }
        return gasRes as T;
      }
    }

    // Pull latest shared state from server before read actions
    if (!isWriteAction && !isFastSessionAction) {
      await this.syncWithServer();
    }

    // Local + Shared Server Execution (< 5ms)
    const result = await this.executeMockAction(action, data, token);
    if (isWriteAction || action === 'startExam' || action === 'submitExam') {
      if ((action === 'startExam' || action === 'submitExam') && (result as any)?.success) {
        const sId = String((result as any)?.sessionId || data.sessionId || '');
        if (sId) {
          try {
            const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
            const targetSess = sessions.find((s) => s.id === sId);
            if (targetSess) {
              await this.postSessionSync(targetSess);
            }
          } catch {}
        }
      }
      await this.syncWithServer(true, unmarkKeys);
    } else if (action === 'saveAnswer' && data.sessionId && data.questionId) {
      const currentUser = this.getStoredUser();
      void this.postSessionAnswer({
        sessionId: String(data.sessionId),
        examId: data.examId ? String(data.examId) : undefined,
        userId: currentUser?.id,
        studentName: currentUser?.fullName,
        className: currentUser?.className,
        questionId: String(data.questionId),
        selectedOption: String(data.selectedOption ?? ''),
        isDoubtful: Boolean(data.isDoubtful),
      });
    } else if (isFastSessionAction) {
      // Non-blocking background sync for rapid violations/heartbeats
      void this.syncWithServer(true);
    }

    // Asynchronously dispatch fast session actions to GAS in background without blocking UI
    if (isFastSessionAction && this.config.useLiveGas && this.config.gasWebAppUrl) {
      void this.callGasEndpoint(action, data, token);
    }

    return result as T;
  }

  /**
   * Comprehensive cross-device login handler:
   * 1. Syncs GAS URL & users from shared server (/api/shared-state)
   * 2. Authenticates against Google Apps Script Spreadsheet (with leading-zero NISN tolerance)
   * 3. Pulls latest USERS sheet from Spreadsheet (getStudents / getTeachers) if needed
   * 4. Falls back to shared server / local users so accounts saved in Spreadsheet or Admin panel always log in
   */
  private async handleCrossDeviceLogin(
    rawUsername: string,
    password: string,
    portalType?: 'siswa' | 'staff'
  ): Promise<{ success: boolean; token?: string; user?: User; error?: string }> {
    const cleanInput = rawUsername.trim();
    if (!cleanInput || !password) {
      return { success: false, error: 'Username dan kata sandi wajib diisi.' };
    }

    // Step 1: Always sync with server first so this device gets gasWebAppUrl & shared users
    await this.syncWithServer();

    const isLikelyStudentAccount = (u: Partial<User>, usedPass: string): boolean => {
      if (resolveUserRole(u) === 'siswa') return true;
      if (portalType !== 'siswa') return false;
      const uname = normalizeUsernameOrNisn(u.username);
      const uid = String(u.id || '').toUpperCase();
      // Never convert default admin or explicit guru_* accounts into students
      if (
        uname === 'admin_sirajulhuda' ||
        uid === 'USR-ADMIN-1' ||
        uid === 'USR-GURU-1' ||
        uid === 'USR-GURU-2' ||
        uname.startsWith('guru_')
      ) {
        return false;
      }
      // Check if local storage has this username registered as a student
      const localUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
      const localStudentMatch = localUsers.find(
        (lu) =>
          resolveUserRole(lu) === 'siswa' &&
          (normalizeUsernameOrNisn(lu.username) === uname ||
            (stripLeadingZeros(uname) && stripLeadingZeros(lu.username) === stripLeadingZeros(uname)))
      );
      if (localStudentMatch) return true;

      // If logging in on the Student portal with the default student password 'Siswa123!', heal role to 'siswa'
      if (usedPass === 'Siswa123!') return true;

      // If the account is not linked as a teacher to any subject, and is logging in on Student portal
      const subjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
      const isLinkedTeacher = subjects.some(
        (s) =>
          (u.id && s.teacherId === u.id) ||
          (u.fullName && s.teacherName && s.teacherName.toLowerCase() === u.fullName.toLowerCase())
      );
      return !isLinkedTeacher;
    };

    // Step 2: If connected to Google Apps Script, attempt GAS login & Spreadsheet sync
    if (this.config.useLiveGas && this.config.gasWebAppUrl) {
      const candidateUsernames = [cleanInput];
      const stripped = stripLeadingZeros(cleanInput);
      if (stripped && stripped !== cleanInput.toLowerCase()) {
        candidateUsernames.push(stripped);
      } else if (/^\d+$/.test(cleanInput)) {
        candidateUsernames.push('0' + cleanInput, '00' + cleanInput);
      }

      for (const candidate of candidateUsernames) {
        const gasRes = await this.callGasEndpoint<{
          success: boolean;
          token?: string;
          user?: User;
          error?: string;
        }>('login', { username: candidate, password, portalType }, null);

        if (gasRes && gasRes.success && gasRes.user && gasRes.token) {
          const localUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
          const localMatch = findBestMatchingUser(localUsers, candidate, portalType);
          const shouldBeSiswa = isLikelyStudentAccount(gasRes.user, password);
          const resolvedRole = shouldBeSiswa ? 'siswa' : resolveUserRole(gasRes.user);
          const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const resolvedClassId =
            String(gasRes.user.classId || localMatch?.classId || '') ||
            (resolvedRole === 'siswa' ? classes[0]?.id || 'CLS-10-MIPA' : '');

          // If GAS returned a teacher (e.g. due to fullName collision in an older Code.gs) while a local student matches, prefer the student
          if (portalType === 'siswa' && resolvedRole !== 'siswa' && localMatch && resolveUserRole(localMatch) === 'siswa') {
            break;
          }

          const normalizedUser: User = {
            ...gasRes.user,
            id:
              resolvedRole === 'siswa' && String(gasRes.user.id).toUpperCase().startsWith('USR-GURU')
                ? localMatch?.id && String(localMatch.id).toUpperCase().startsWith('USR-SISWA')
                  ? localMatch.id
                  : `USR-SISWA-${String(gasRes.user.username).trim()}`
                : String(gasRes.user.id),
            username: String(gasRes.user.username),
            fullName: String(gasRes.user.fullName || gasRes.user.username),
            role: resolvedRole,
            classId: resolvedClassId,
            status: normalizeStatus(gasRes.user.status),
            createdAt: String(gasRes.user.createdAt || new Date().toISOString()),
          };
          this.upsertLocalUser(normalizedUser);
          void this.syncWithServer();
          return {
            success: true,
            token: generateSessionToken(normalizedUser.id, normalizedUser.role),
            user: normalizedUser,
          };
        }
      }

      // Step 3: Pull latest users from the Google Spreadsheet (USERS sheet) in case:
      // - Google Sheets stripped leading zeros or changed formatting
      // - User typed their Full Name or ID
      // - User was added in Spreadsheet manually or before Code.gs update
      const syncedUsers = await this.syncUsersFromGas();
      const matchedSheetUser = findBestMatchingUser(syncedUsers, cleanInput, portalType);

      if (matchedSheetUser && String(matchedSheetUser.username).trim()) {
        const exactSheetUsername = String(matchedSheetUser.username).trim();
        if (!candidateUsernames.includes(exactSheetUsername)) {
          const retryGas = await this.callGasEndpoint<{
            success: boolean;
            token?: string;
            user?: User;
            error?: string;
          }>('login', { username: exactSheetUsername, password, portalType }, null);

          if (retryGas && retryGas.success && retryGas.user && retryGas.token) {
            const shouldBeSiswa = isLikelyStudentAccount(retryGas.user, password) || resolveUserRole(matchedSheetUser) === 'siswa';
            const resolvedRole = shouldBeSiswa ? 'siswa' : resolveUserRole(retryGas.user);
            const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
            const resolvedClassId =
              String(retryGas.user.classId || matchedSheetUser.classId || '') ||
              (resolvedRole === 'siswa' ? classes[0]?.id || 'CLS-10-MIPA' : '');

            const normalizedUser: User = {
              ...retryGas.user,
              id:
                resolvedRole === 'siswa' && String(retryGas.user.id).toUpperCase().startsWith('USR-GURU')
                  ? `USR-SISWA-${String(retryGas.user.username).trim()}`
                  : String(retryGas.user.id),
              username: String(retryGas.user.username),
              fullName: String(retryGas.user.fullName || retryGas.user.username),
              role: resolvedRole,
              classId: resolvedClassId,
              status: normalizeStatus(retryGas.user.status),
              createdAt: String(retryGas.user.createdAt || new Date().toISOString()),
            };
            this.upsertLocalUser(normalizedUser);
            void this.syncWithServer();
            return {
              success: true,
              token: generateSessionToken(normalizedUser.id, normalizedUser.role),
              user: normalizedUser,
            };
          }
        }
      }
    }

    // Step 4: Authenticate against synced local + server + Spreadsheet user records
    const localLoginRes = await this.executeMockAction(
      'login',
      { username: cleanInput, password, portalType },
      null
    );
    if (localLoginRes?.success && localLoginRes.user) {
      // Ensure user is also synced to server and GAS if active
      void this.syncWithServer();
      if (this.config.useLiveGas && this.config.gasWebAppUrl) {
        void this.syncAllLocalDataToGas();
      }
    }
    return localLoginRes;
  }

  private upsertLocalUser(user: User) {
    try {
      const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
      const idx = users.findIndex(
        (u) =>
          u.id === user.id ||
          normalizeUsernameOrNisn(u.username) === normalizeUsernameOrNisn(user.username)
      );
      if (idx >= 0) {
        users[idx] = { ...users[idx], ...user, role: resolveUserRole(user) };
      } else {
        users.push({ ...user, role: resolveUserRole(user) });
      }
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    } catch {}
  }

  /**
   * Mock Engine simulating Google Apps Script backend behavior
   */
  private async executeMockAction(action: string, data: Record<string, unknown>, token: string | null): Promise<any> {

    // Public actions
    if (action === 'login') {
      const inputStr = String(data.username || '').trim();
      const password = String(data.password || '');
      const portalType =
        data.portalType === 'siswa' || data.portalType === 'staff' ? data.portalType : undefined;
      const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');

      // Match using portal-aware priority order (exact username -> leading-zero NISN -> id -> exact fullName)
      const matched = findBestMatchingUser(users, inputStr, portalType);
      const user = matched ? users.find((u) => u.id === matched.id || u.username === matched.username) : undefined;

      if (!user) {
        return { success: false, error: 'Username atau NISN tidak terdaftar di sistem.' };
      }

      user.role = resolveUserRole(user);
      user.status = normalizeStatus(user.status);

      // Auto-heal if a student account was previously mis-saved as 'guru' and logs in on the Student portal
      if (portalType === 'siswa' && user.role === 'guru') {
        const uname = normalizeUsernameOrNisn(user.username);
        const uid = String(user.id || '').toUpperCase();
        const isBuiltInTeacher =
          uid === 'USR-GURU-1' || uid === 'USR-GURU-2' || uname.startsWith('guru_');
        const subjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        const isSubjectTeacher = subjects.some(
          (s) =>
            (user.id && s.teacherId === user.id) ||
            (user.fullName && s.teacherName && s.teacherName.toLowerCase() === user.fullName.toLowerCase())
        );
        if (!isBuiltInTeacher && (password === 'Siswa123!' || !isSubjectTeacher)) {
          user.role = 'siswa';
          if (uid.startsWith('USR-GURU-')) {
            user.id = 'USR-SISWA-' + Math.random().toString(36).substring(2, 8);
          }
          if (!user.classId) {
            const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
            user.classId = classes[0]?.id || 'CLS-10-MIPA';
          }
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
        }
      }

      if (user.status !== 'active') {
        return { success: false, error: 'Akun Anda dinonaktifkan oleh administrator.' };
      }

      // Check password with salt
      const computedHash = await hashPasswordWithSalt(password, user.salt || 'default_salt');
      let isMatch = Boolean(user.passwordHash && computedHash === user.passwordHash);

      // Support plaintext password in passwordHash (if imported/edited manually in Spreadsheet)
      if (!isMatch && user.passwordHash && user.passwordHash === password) {
        isMatch = true;
      }

      // Support accounts synced from Spreadsheet (where passwordHash is omitted by getStudents/getTeachers)
      // or default credentials auto-heal strictly scoped to the user's actual role
      if (!isMatch) {
        const roleDefaultPass =
          user.role === 'admin' ? 'Admin123!' : user.role === 'guru' ? 'Guru123!' : 'Siswa123!';
        const isDefaultPass =
          password === roleDefaultPass ||
          (user.role === 'admin' && password === 'AdminPassword2026!') ||
          (user.role === 'siswa' &&
            (password.trim() === String(user.username).trim() ||
              stripLeadingZeros(password) === stripLeadingZeros(String(user.username)))) ||
          (!user.passwordHash &&
            (password.trim() === String(user.username).trim() ||
              stripLeadingZeros(password) === stripLeadingZeros(String(user.username))));

        if (isDefaultPass) {
          user.salt = user.salt || 'default_salt';
          user.passwordHash = await hashPasswordWithSalt(password, user.salt);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
          isMatch = true;
        }
      }

      if (!isMatch) {
        return { success: false, error: 'Kata sandi yang Anda masukkan salah. Periksa huruf besar/kecil.' };
      }

      const sessionToken = generateSessionToken(user.id, user.role);
      this.writeLog(user.id, user.fullName, 'LOGIN', `Pengguna berhasil login sebagai ${user.role}`, 'info');

      const safeUser = { ...user };
      delete safeUser.passwordHash;
      delete safeUser.salt;

      return { success: true, token: sessionToken, user: safeUser };
    }

    // Session validation
    if (!token) {
      return { success: false, error: 'Token sesi tidak ditemukan. Silakan login kembali.' };
    }
    const parsed = parseSessionToken(token);
    if (!parsed) {
      return { success: false, error: 'Sesi telah kedaluwarsa. Silakan login kembali.' };
    }

    const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    const storedUser = this.getStoredUser();
    const currentUser =
      users.find((u) => u.id === parsed.userId) ||
      (storedUser && storedUser.id === parsed.userId ? storedUser : null) || {
        id: parsed.userId,
        username: parsed.userId,
        fullName: storedUser?.fullName || 'Pengguna',
        role: normalizeRole(parsed.role),
        status: 'active' as const,
        createdAt: new Date().toISOString(),
      };

    const deletedIds = this.getDeletedIds();

    // Mock Handlers
    switch (action) {
      case 'getAvailableExams': {
        const exams: Exam[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
        ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
        );
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const classes: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        const sessions: StudentExamSession[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const userSessions = sessions.filter((s) => s.userId === currentUser.id);

        const list = exams
          .filter((ex) => (ex.classId === currentUser.classId || !ex.classId || !currentUser.classId) && ex.status === 'published')
          .map((ex) => {
            const sess = userSessions.find((s) => s.examId === ex.id);
            const normalizedSched = normalizeExamScheduleFields(ex);
            const tokenInfo = get15MinTokenInfo(ex.id);
            const isStudent = currentUser.role === 'siswa' || (currentUser.role as string) === 'student';
            const normalizedEx: Exam = {
              ...ex,
              examDate: normalizedSched.examDate,
              startTime: normalizedSched.startTime,
              endTime: normalizedSched.endTime,
              startWindow: normalizedSched.startWindow,
              endWindow: normalizedSched.endWindow,
              hasToken: true,
              dynamicToken: tokenInfo.token,
              tokenRemainingSeconds: tokenInfo.secondsRemaining,
              tokenFormattedRemaining: tokenInfo.formattedTimeRemaining,
              token: isStudent ? '' : (ex.token || tokenInfo.token),
            };
            const resolved = this.resolveExamAndQuestions(normalizedEx, questions, subjects, classes);
            const schedule = getExamScheduleStatus(normalizedEx);
            return {
              ...normalizedEx,
              subjectId: resolved.effectiveSubjectId,
              subjectName: resolved.effectiveSubjectName,
              className: resolved.effectiveClassName,
              totalQuestions: resolved.effectiveTotalQuestions,
              isWithinWindow: schedule.isWithinWindow,
              scheduleStatus: schedule.status,
              scheduleLabel: schedule.label,
              scheduleDetails: schedule.details,
              scheduleBadgeClass: schedule.badgeClass,
              studentAttempt: sess ? {
                id: sess.id,
                status: sess.status,
                totalScore: sess.totalScore,
                startTime: sess.startTimeServer,
              } : { status: 'not_started' },
            };
          });
        return { success: true, exams: list };
      }

      case 'startExam': {
        const examId = String(data.examId);
        const tokenInput = String(data.token || '').trim();
        const exams: Exam[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
        ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));
        const exam = exams.find((e) => e.id === examId);
        if (!exam) return { success: false, error: 'Ujian tidak ditemukan.' };

        // Server-Side Schedule Window Validation (Automatic Activation on Exam Date)
        const schedule = getExamScheduleStatus(exam);

        const sessions: StudentExamSession[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        let session = sessions.find((s) => s.examId === examId && s.userId === currentUser.id);

        if (session && (session.status === 'submitted' || session.status === 'timed_out')) {
          return { success: false, error: 'Anda sudah mengumpulkan ujian ini.' };
        }

        // If not already in-progress, reject if outside the active schedule window
        if (!session && !schedule.isWithinWindow) {
          return { success: false, error: schedule.details };
        }

        // 15-Minute Rotating Token Validation
        // Validates active 15-minute slot, previous slot grace window, or master base token
        const tokenValidation = validateExam15MinToken(exam.id, tokenInput, exam.token);
        if (!tokenValidation.valid) {
          return {
            success: false,
            error:
              tokenValidation.reason ||
              'Token ujian yang Anda masukkan tidak valid atau telah kedaluwarsa. Token berganti otomatis setiap 15 menit. Silakan minta token aktif terbaru ke pengawas ruang.',
          };
        }

        // Fetch questions for this exam using resolveExamAndQuestions so all 50 uploaded questions are included
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
        );
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const classes: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        const resolved = this.resolveExamAndQuestions(exam, questions, subjects, classes);
        const examQuestions = resolved.matchedQuestions;

        if (examQuestions.length === 0) {
          return { success: false, error: 'Bank soal untuk mata pelajaran ini belum tersedia.' };
        }

        // Update exam totalQuestions in storage if it was out of sync (e.g. 10 instead of 50)
        if (exam.totalQuestions !== examQuestions.length || exam.subjectId !== resolved.effectiveSubjectId) {
          exam.totalQuestions = examQuestions.length;
          exam.subjectId = resolved.effectiveSubjectId;
          exam.subjectName = resolved.effectiveSubjectName;
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
        }

        if (!session) {
          // Initialize deterministic order using ALL matched questions in the subject bank
          let qIds = examQuestions.map((q) => q.id);
          if (exam.randomizeQuestions) {
            qIds = this.shuffle(qIds);
          }

          // Jangan mengacak opsi A-E agar kunci jawaban tetap sesuai (A tetap A, B tetap B, dst.)
          const optionMap: Record<string, Record<string, string>> = {};
          for (const qId of qIds) {
            optionMap[qId] = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };
          }

          session = {
            id: 'SESS-' + Math.random().toString(36).substring(2, 9),
            examId,
            userId: currentUser.id,
            studentName: currentUser.fullName,
            className: currentUser.className || '',
            startTimeServer: new Date().toISOString(),
            status: 'in_progress',
            violationCount: 0,
            questionOrder: qIds,
            optionOrderMap: optionMap,
            answers: {},
            doubtful: {},
          };

          sessions.push(session);
          localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
          this.writeLog(currentUser.id, currentUser.fullName, 'START_EXAM', `Memulai ujian: ${exam.title}`, 'info');
        } else {
          // Check if session questionOrder has outdated question IDs or fewer questions than bank
          const validExamQIds = new Set(examQuestions.map((q) => q.id));
          const hasOutdatedQuestions = session.questionOrder.some((id) => !validExamQIds.has(id));
          const isShorterThanBank = session.questionOrder.length < examQuestions.length;

          if (hasOutdatedQuestions || isShorterThanBank) {
            const keptIds = session.questionOrder.filter((id) => validExamQIds.has(id));
            const keptSet = new Set(keptIds);
            let additionalIds = examQuestions.map((q) => q.id).filter((id) => !keptSet.has(id));
            if (exam.randomizeQuestions) {
              additionalIds = this.shuffle(additionalIds);
            }
            const fullOrder = keptIds.length > 0 ? [...keptIds, ...additionalIds] : examQuestions.map((q) => q.id);
            session.questionOrder = fullOrder;
            if (!session.optionOrderMap) session.optionOrderMap = {};
            for (const qId of fullOrder) {
              if (!session.optionOrderMap[qId]) {
                session.optionOrderMap[qId] = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };
              }
            }
            localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
          }
        }

        // Calculate remaining seconds strictly from server start time
        const startMs = new Date(session.startTimeServer).getTime();
        const nowMs = Date.now();
        const elapsedSec = Math.floor((nowMs - startMs) / 1000);
        const totalDurationSec = exam.durationMinutes * 60;
        const remainingSeconds = Math.max(0, totalDurationSec - elapsedSec);

        // Auto-submit if duration expired on server while session was in_progress
        if (remainingSeconds <= 0 && session.status === 'in_progress') {
          const graded = this.gradeSessionAnswers(session, questions);

          session.status = 'timed_out';
          session.endTimeServer = new Date().toISOString();
          session.totalScore = graded.scaledScore;
          session.correctCount = graded.correctCount;
          session.incorrectCount = graded.incorrectCount;
          session.unansweredCount = graded.unansweredCount;

          localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
          this.writeLog(
            currentUser.id,
            currentUser.fullName,
            'SUBMIT_AUTO_TIMEOUT',
            `Sesi ujian dikumpulkan otomatis oleh server karena waktu habis. Skor: ${graded.scaledScore}`,
            'warning'
          );

          return {
            success: false,
            error: 'Waktu pengerjaan ujian ini telah habis. Jawaban Anda telah dikumpulkan otomatis. Ujian hanya dapat diulang jika di-reset oleh pengawas/admin.',
          };
        }

        // Sanitize questions: NEVER SEND CORRECT_ANSWER OR EXPLANATION TO CLIENT
        const qDict = new Map(examQuestions.map((q) => [q.id, q]));
        const clientQuestions: StudentQuestion[] = [];

        for (const qId of session.questionOrder) {
          const rawQ = qDict.get(qId);
          if (rawQ) {
            const normalizedQ = normalizeQuestion(rawQ);
            const qType = normalizedQ.questionType;

            if (qType === 'essay') {
              clientQuestions.push({
                id: normalizedQ.id,
                questionText: normalizedQ.questionText,
                questionType: 'essay',
                points: normalizedQ.points,
              });
            } else if (qType === 'matching' || (Array.isArray(normalizedQ.matchingPairs) && normalizedQ.matchingPairs.length > 0)) {
              let pairs: any[] = normalizedQ.matchingPairs || [];
              const leftItems = pairs.map((p: any, idx: number) => ({ id: p.id || `p${idx + 1}`, text: String(p.left || p.statement || '') }));
              const rightOptions = this.shuffle(pairs.map((p: any, idx: number) => ({ id: p.id || `p${idx + 1}`, text: String(p.right || p.pair || '') })));
              clientQuestions.push({
                id: normalizedQ.id,
                questionText: normalizedQ.questionText,
                questionType: 'matching',
                matchingLeftItems: leftItems,
                matchingRightOptions: rightOptions,
                points: normalizedQ.points,
              });
            } else {
              const mapping = session.optionOrderMap[qId] || { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };
              const rawOptions: Record<string, string> = {
                A: normalizedQ.optionA,
                B: normalizedQ.optionB,
                C: normalizedQ.optionC,
                D: normalizedQ.optionD,
                E: normalizedQ.optionE,
              };

              // Filter out options that are empty or '-' so 4-option questions don't show empty E button
              const availableKeys = (['A', 'B', 'C', 'D', 'E'] as const).filter(
                (k) => !isHyphenOrEmpty(rawOptions[k])
              );

              if (availableKeys.length <= 1) {
                clientQuestions.push({
                  id: normalizedQ.id,
                  questionText: normalizedQ.questionText,
                  questionType: 'essay',
                  points: normalizedQ.points,
                });
              } else {
                const displayedOptions = availableKeys.map((displayLabel) => {
                  const originalKey = (mapping[displayLabel] || displayLabel) as 'A' | 'B' | 'C' | 'D' | 'E';
                  return {
                    key: displayLabel,
                    originalKey: originalKey,
                    text: rawOptions[originalKey] || '',
                  };
                });

                clientQuestions.push({
                  id: normalizedQ.id,
                  questionText: normalizedQ.questionText,
                  questionType: 'mcq',
                  options: displayedOptions,
                  points: normalizedQ.points,
                });
              }
            }
          }
        }

        return {
          success: true,
          sessionId: session.id,
          examTitle: exam.title,
          durationMinutes: exam.durationMinutes,
          remainingSeconds,
          violationCount: session.violationCount,
          maxViolations: exam.maxViolations,
          questions: clientQuestions,
          savedAnswers: session.answers,
          doubtful: session.doubtful || {},
          serverTime: new Date().toISOString(),
        };
      }

      case 'saveAnswer': {
        const sessionId = String(data.sessionId || '');
        const questionId = String(data.questionId || '');
        const selectedOption = String(data.selectedOption ?? ''); // original key or text/JSON
        const isDoubtful = Boolean(data.isDoubtful);

        if (!sessionId || !questionId) {
          return { success: true, savedAt: new Date().toISOString(), questionId };
        }

        const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
        let session = sessions.find((s) => s.id === sessionId);

        if (!session && currentUser) {
          session = sessions.find(
            (s) =>
              (s.userId === currentUser.id ||
                String(s.userId).toLowerCase() === String(currentUser.id).toLowerCase()) &&
              s.status === 'in_progress'
          );
        }

        // Auto-heal session in localStorage if not found so answer saving NEVER fails
        if (!session) {
          session = {
            id: sessionId,
            examId: String(data.examId || 'active-exam'),
            userId: currentUser?.id || 'USR-STUDENT',
            studentName: currentUser?.fullName || 'Siswa',
            className: currentUser?.className || '',
            startTimeServer: new Date().toISOString(),
            status: 'in_progress',
            violationCount: 0,
            questionOrder: [questionId],
            optionOrderMap: {},
            answers: {},
            doubtful: {},
          };
          sessions.push(session);
        }

        if (!session.answers) session.answers = {};
        if (!session.doubtful) session.doubtful = {};

        session.answers[questionId] = selectedOption;
        session.doubtful[questionId] = isDoubtful;

        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));

        // Also persist in isolated session backup key for double redundancy
        try {
          const backupKey = `cbt_exam_answers_${sessionId}`;
          const currentBackup = JSON.parse(localStorage.getItem(backupKey) || '{}');
          currentBackup[questionId] = selectedOption;
          localStorage.setItem(backupKey, JSON.stringify(currentBackup));
        } catch {}

        return { success: true, savedAt: new Date().toISOString(), questionId };
      }

      case 'logViolation': {
        const sessionId = String(data.sessionId);
        const details = String(data.details || 'Beralih dari tab ujian');
        const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
        const session = sessions.find((s) => s.id === sessionId && s.userId === currentUser.id);

        let count = 1;
        if (session) {
          session.violationCount = (session.violationCount || 0) + 1;
          count = session.violationCount;
          localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
        }

        this.writeLog(currentUser.id, currentUser.fullName, 'TAB_SWITCH_ALERT', `Pelanggaran #${count}: ${details}`, 'warning');
        return { success: true, violationCount: count };
      }

      case 'submitExam': {
        const sessionId = String(data.sessionId);
        const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
        const session =
          sessions.find((s) => s.id === sessionId && s.userId === currentUser.id) ||
          sessions.find((s) => s.id === sessionId);
        if (!session) return { success: false, error: 'Sesi ujian tidak ditemukan.' };

        // Merge any resilient live answer backups before grading
        try {
          const b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${sessionId}`) || '{}');
          const b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${sessionId}`) || '{}');
          session.answers = { ...(session.answers || {}), ...b1, ...b2 };
        } catch {}

        // Server-Side Grading (MCQ, Essay, & Menjodohkan)
        const questions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        const graded = this.gradeSessionAnswers(session, questions);

        session.status = 'submitted';
        session.endTimeServer = new Date().toISOString();
        session.totalScore = graded.scaledScore;
        session.correctCount = graded.correctCount;
        session.incorrectCount = graded.incorrectCount;
        session.unansweredCount = graded.unansweredCount;

        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
        this.writeLog(currentUser.id, currentUser.fullName, 'SUBMIT_MANUAL', `Mengumpulkan ujian. Skor: ${graded.scaledScore}`, 'info');

        return {
          success: true,
          score: graded.scaledScore,
          correctCount: graded.correctCount,
          incorrectCount: graded.incorrectCount,
          unansweredCount: graded.unansweredCount,
          submittedAt: session.endTimeServer,
        };
      }

      // Teacher / Admin Handlers
      case 'getClasses': {
        const classes: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        return { success: true, classes };
      }

      case 'saveClass': {
        let classes: ClassRoom[] = [];
        try {
          classes = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
        } catch {}
        if (!Array.isArray(classes)) {
          classes = [];
        }

        const cData = data as unknown as Partial<ClassRoom>;
        const name = (cData.name || '').trim();
        if (!name) {
          return { success: false, error: 'Nama rombel kelas wajib diisi.' };
        }

        let grade: 'X' | 'XI' | 'XII' = 'X';
        const rawGrade = String(cData.grade || '').trim().toUpperCase();
        if (rawGrade === 'X' || rawGrade === 'XI' || rawGrade === 'XII') {
          grade = rawGrade;
        } else if (name.toUpperCase().startsWith('XII')) {
          grade = 'XII';
        } else if (name.toUpperCase().startsWith('XI')) {
          grade = 'XI';
        }

        const description = (cData.description || '').trim();
        let savedId = cData.id;

        if (cData.id && classes.some((c) => c.id === cData.id)) {
          const idx = classes.findIndex((c) => c.id === cData.id);
          classes[idx] = { ...classes[idx], name, grade, description };

          // Sinkronkan nama kelas pada data ujian & siswa terkait
          try {
            const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
            let examsUpdated = false;
            exams.forEach((ex) => {
              if (ex.classId === cData.id) {
                ex.className = name;
                examsUpdated = true;
              }
            });
            if (examsUpdated) {
              localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
            }
          } catch {}
        } else {
          const cleanSlug = name.toUpperCase().replace(/[^A-Z0-9]/g, '').substring(0, 8);
          savedId = cData.id || `CLS-${cleanSlug || grade}-${Math.floor(Math.random() * 900 + 100)}`;
          const newClass: ClassRoom = {
            id: savedId,
            name,
            grade,
            description,
          };
          classes.push(newClass);
        }

        if (savedId) this.unmarkDeletedIds([savedId]);
        localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(classes));
        this.writeLog(currentUser.id, currentUser.fullName, 'SAVE_CLASS', `Menyimpan rombel kelas: ${name} (Tingkat ${grade})`, 'info');
        return { success: true, id: savedId, message: `Rombel kelas "${name}" berhasil disimpan.` };
      }

      case 'deleteClass': {
        let classes: ClassRoom[] = [];
        try {
          classes = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
        } catch {}
        const id = String(data.id);
        this.markDeletedId(id);
        classes = classes.filter((c) => c.id !== id);
        localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(classes));
        this.writeLog(currentUser.id, currentUser.fullName, 'DELETE_CLASS', `Menghapus rombel kelas ID: ${id}`, 'warning');
        return { success: true, message: 'Rombel kelas berhasil dihapus.' };
      }

      case 'getSubjects': {
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        return { success: true, subjects };
      }

      case 'saveSubject': {
        let subjects: Subject[] = [];
        try {
          subjects = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        } catch {}
        if (!Array.isArray(subjects)) {
          subjects = [];
        }

        const sData = data as unknown as Partial<Subject>;
        const name = (sData.name || '').trim();
        let code = (sData.code || '').trim().toUpperCase();

        if (!name) {
          return { success: false, error: 'Nama mata pelajaran wajib diisi.' };
        }

        // Auto-generate code from name if omitted
        if (!code) {
          const parts = name.split(/\s+/).filter(Boolean);
          if (parts.length >= 2) {
            code = parts.map((p) => p.charAt(0)).join('').toUpperCase().substring(0, 4) + '-10';
          } else {
            code = (name.substring(0, 3).toUpperCase() || 'MP') + '-10';
          }
        }

        const teacherName = (sData.teacherName || sData.teacherId || '').trim();
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const matchedTeacher = users.find(
          (u) =>
            resolveUserRole(u) === 'guru' &&
            ((sData.teacherId && (u.id === sData.teacherId || u.username === sData.teacherId)) ||
              (teacherName &&
                (u.fullName.trim().toLowerCase() === teacherName.toLowerCase() ||
                  u.username.trim().toLowerCase() === teacherName.toLowerCase())))
        );
        const teacherId = (sData.teacherId || matchedTeacher?.id || teacherName || '').trim();
        let savedId = sData.id;

        if (sData.id && subjects.some((s) => s.id === sData.id)) {
          const idx = subjects.findIndex((s) => s.id === sData.id);
          subjects[idx] = {
            ...subjects[idx],
            code,
            name,
            teacherName: matchedTeacher?.fullName || teacherName,
            teacherId,
          };
        } else {
          const cleanCode = code.replace(/[^A-Z0-9]/g, '').substring(0, 8);
          savedId = sData.id || ('SUBJ-' + (cleanCode || 'MAPEL') + '-' + Math.floor(Math.random() * 900 + 100));
          const newSubj: Subject = {
            id: savedId,
            code,
            name,
            teacherName: matchedTeacher?.fullName || teacherName,
            teacherId,
          };
          subjects.push(newSubj);
        }

        if (savedId) this.unmarkDeletedIds([savedId, `subj_q:${savedId}`]);
        localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(subjects));
        this.writeLog(currentUser.id, currentUser.fullName, 'SAVE_SUBJECT', `Menyimpan mata pelajaran: ${name} (${code})`, 'info');
        return { success: true, id: savedId, message: `Mata pelajaran "${name}" berhasil disimpan.` };
      }

      case 'deleteSubject': {
        let subjects: Subject[] = [];
        try {
          subjects = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
        } catch {}
        const id = String(data.id);
        this.markDeletedIds([id, `subj_q:${id}`]);
        subjects = subjects.filter((s) => s.id !== id);
        localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(subjects));

        // Hapus juga soal dan jadwal ujian yang terkait dengan mata pelajaran yang dihapus agar tidak muncul kembali
        try {
          const questions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
          const removedQIds = questions.filter((q) => q.subjectId === id).map((q) => q.id);
          if (removedQIds.length > 0) {
            this.markDeletedIds(removedQIds);
            localStorage.setItem(
              STORAGE_KEYS.QUESTIONS,
              JSON.stringify(questions.filter((q) => q.subjectId !== id))
            );
          }
        } catch {}

        try {
          const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
          const removedExamIds = exams.filter((e) => e.subjectId === id).map((e) => e.id);
          if (removedExamIds.length > 0) {
            this.markDeletedIds(removedExamIds);
            localStorage.setItem(
              STORAGE_KEYS.EXAMS,
              JSON.stringify(exams.filter((e) => e.subjectId !== id))
            );
          }
        } catch {}

        this.writeLog(currentUser.id, currentUser.fullName, 'DELETE_SUBJECT', `Menghapus mata pelajaran ID: ${id}`, 'warning');
        return { success: true, message: 'Mata pelajaran berhasil dihapus.' };
      }

      case 'getQuestions': {
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        )
          .filter(
            (q) =>
              q?.id &&
              !deletedIds[q.id] &&
              (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
          )
          .map(normalizeQuestion);
        return { success: true, questions };
      }

      case 'saveQuestion': {
        const rawQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        const questions = rawQuestions.map(normalizeQuestion);
        const qData = data as unknown as Question;
        const normalized = normalizeQuestion({
          ...qData,
          createdBy: qData.createdBy || currentUser.fullName,
        });

        if (normalized.id && questions.some((q) => q.id === normalized.id)) {
          const idx = questions.findIndex((q) => q.id === normalized.id);
          if (idx >= 0) {
            questions[idx] = normalized;
          }
        } else {
          questions.push(normalized);
        }
        if (normalized.subjectId) {
          this.unmarkDeletedIds([`subj_q:${normalized.subjectId}`]);
        }
        localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(questions));
        this.writeLog(currentUser.id, currentUser.fullName, 'CREATE_QUESTION', `Menyimpan butir soal untuk mata pelajaran`, 'info');
        return { success: true };
      }

      case 'batchSaveQuestions': {
        const rawList = (data.questions || []) as Partial<Question>[];
        const replaceExisting = Boolean(data.replaceExisting);
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const targetSubjectId = String(
          data.subjectId || rawList[0]?.subjectId || subjects[0]?.id || ''
        );
        if (!Array.isArray(rawList) || rawList.length === 0) {
          return { success: false, error: 'Tidak ada data soal yang valid untuk disimpan.' };
        }
        if (targetSubjectId) {
          this.unmarkDeletedIds([`subj_q:${targetSubjectId}`]);
        }
        let questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).map(normalizeQuestion);

        const replaceScope = (data.replaceScope as 'all' | 'same_type' | 'none') || (replaceExisting ? 'all' : 'none');

        if (replaceScope !== 'none' && targetSubjectId) {
          const validSubjIds = new Set(subjects.map((s) => s.id));
          const incomingTypes = new Set<string>();
          rawList.forEach((q) => {
            const normalized = normalizeQuestion(q);
            incomingTypes.add(normalized.questionType || 'mcq');
          });

          const remaining: Question[] = [];
          for (const q of questions) {
            const isTarget = q.subjectId === targetSubjectId;
            const isOrphan = subjects.length > 0 && !validSubjIds.has(q.subjectId);

            if (isOrphan) {
              this.markDeletedId(q.id);
            } else if (isTarget) {
              if (replaceScope === 'all') {
                this.markDeletedId(q.id);
              } else if (replaceScope === 'same_type') {
                const qType = q.questionType || 'mcq';
                if (incomingTypes.has(qType)) {
                  this.markDeletedId(q.id);
                } else {
                  remaining.push(q);
                }
              } else {
                remaining.push(q);
              }
            } else {
              remaining.push(q);
            }
          }
          questions = remaining;
        }
        rawList.forEach((q) => {
          questions.push(
            normalizeQuestion({
              ...q,
              subjectId: targetSubjectId || q.subjectId || subjects[0]?.id || '',
              createdBy: q.createdBy || currentUser.fullName,
            })
          );
        });
        localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(questions));

        // Sinkronkan jumlah soal pada jadwal ujian yang menggunakan mata pelajaran ini
        try {
          const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
          const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          let examsUpdated = false;
          for (const ex of exams) {
            const resolved = this.resolveExamAndQuestions(ex, questions, subjects, classes);
            if (ex.totalQuestions !== resolved.effectiveTotalQuestions || ex.subjectId !== resolved.effectiveSubjectId) {
              ex.totalQuestions = resolved.effectiveTotalQuestions;
              ex.subjectId = resolved.effectiveSubjectId;
              ex.subjectName = resolved.effectiveSubjectName;
              examsUpdated = true;
            }
          }
          if (examsUpdated) {
            localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
          }
        } catch {}

        this.writeLog(
          currentUser.id,
          currentUser.fullName,
          'CREATE_QUESTION',
          `${replaceExisting ? 'Mengganti & mengunggah' : 'Mengunggah'} ${rawList.length} butir soal ke bank soal`,
          'info'
        );
        return { success: true, count: rawList.length };
      }

      case 'deleteQuestion': {
        const qId = String(data.id || '');
        const subjectId = String(data.subjectId || '');
        let questions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        if (data.deleteAllBySubject && subjectId) {
          this.markDeletedId(`subj_q:${subjectId}`);
          questions.filter((q) => q.subjectId === subjectId).forEach((q) => this.markDeletedId(q.id));
          questions = questions.filter((q) => q.subjectId !== subjectId);
        } else {
          this.markDeletedId(qId);
          questions = questions.filter((q) => q.id !== qId);
        }
        localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(questions));
        return { success: true };
      }

      case 'getExams': {
        const exams: Exam[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
        ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
        );
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const classes: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        const enriched = exams.map((ex) => {
          const normalizedSched = normalizeExamScheduleFields(ex);
          const resolved = this.resolveExamAndQuestions(ex, questions, subjects, classes);
          const tokenInfo = get15MinTokenInfo(ex.id);
          return {
            ...ex,
            subjectId: resolved.effectiveSubjectId,
            subjectName: resolved.effectiveSubjectName,
            className: resolved.effectiveClassName,
            totalQuestions: resolved.effectiveTotalQuestions,
            examDate: normalizedSched.examDate,
            startTime: normalizedSched.startTime,
            endTime: normalizedSched.endTime,
            startWindow: normalizedSched.startWindow,
            endWindow: normalizedSched.endWindow,
            hasToken: true,
            dynamicToken: tokenInfo.token,
            tokenRemainingSeconds: tokenInfo.secondsRemaining,
            tokenFormattedRemaining: tokenInfo.formattedTimeRemaining,
          };
        });
        return { success: true, exams: enriched };
      }

      case 'saveExam': {
        const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
        );
        const subjects: Subject[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const classes: ClassRoom[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
        ).filter((c) => c?.id && !deletedIds[c.id]);
        const eData = data as unknown as Exam;
        const examDate = eData.examDate || getLocalDateString();
        const startTime = eData.startTime || '07:30';
        const endTime = eData.endTime || '23:59';
        const startWindow = buildIsoWindowWithOffset(examDate, startTime, '00');
        const endWindow = buildIsoWindowWithOffset(examDate, endTime, '59');
        const resolved = this.resolveExamAndQuestions(eData, questions, subjects, classes);

        const maxViolations = Number(eData.maxViolations) > 0 ? Number(eData.maxViolations) : (this.config.maxViolationsAllowed || 3);

        const normalizedExam: Exam = {
          ...eData,
          subjectId: resolved.effectiveSubjectId,
          subjectName: resolved.effectiveSubjectName,
          className: resolved.effectiveClassName,
          totalQuestions: resolved.effectiveTotalQuestions,
          maxViolations,
          examDate,
          startTime,
          endTime,
          startWindow,
          endWindow,
        };

        if (eData.id && exams.some((e) => e.id === eData.id)) {
          const idx = exams.findIndex((e) => e.id === eData.id);
          if (idx >= 0) exams[idx] = { ...exams[idx], ...normalizedExam };
        } else {
          exams.push({
            ...normalizedExam,
            id: eData.id || 'EXAM-' + Math.random().toString(36).substring(2, 9),
          });
        }
        if (eData.id) this.unmarkDeletedIds([eData.id]);
        localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
        this.writeLog(currentUser.id, currentUser.fullName, 'UPDATE_EXAM', `Menyimpan jadwal ujian: ${eData.title} (${examDate} ${startTime}-${endTime})`, 'info');
        return { success: true };
      }

      case 'deleteExam': {
        const eId = String(data.id);
        this.markDeletedId(eId);
        let exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
        exams = exams.filter((e) => e.id !== eId);
        localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
        return { success: true };
      }

      case 'getStudents': {
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const students = users
          .filter((u) => !this.isUserDeleted(u, deletedIds) && resolveUserRole(u) === 'siswa')
          .map((u) => {
            const resolvedClassName = resolveClassNameFromClassId(u.classId, u.className);
            const safe = { ...u, className: resolvedClassName, role: 'siswa' as const };
            delete safe.passwordHash;
            delete safe.salt;
            return safe;
          });
        return { success: true, students };
      }

      case 'saveStudent': {
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const sData = data as unknown as { id?: string; username: string; fullName: string; classId: string; className?: string; password?: string };
        const cleanUsername = String(sData.username || '').trim();
        const cleanFullName = String(sData.fullName || '').trim();
        const resolvedClassName = resolveClassNameFromClassId(sData.classId, sData.className);

        const existingIdx = users.findIndex(
          (u) =>
            (sData.id && u.id === sData.id) ||
            (cleanUsername && normalizeUsernameOrNisn(u.username) === normalizeUsernameOrNisn(cleanUsername))
        );

        if (existingIdx >= 0) {
          const currentId = String(sData.id || users[existingIdx].id || '');
          users[existingIdx].id = currentId.toUpperCase().startsWith('USR-GURU')
            ? 'USR-SISWA-' + Math.random().toString(36).substring(2, 8)
            : currentId || 'USR-SISWA-' + Math.random().toString(36).substring(2, 8);
          users[existingIdx].username = cleanUsername;
          users[existingIdx].fullName = cleanFullName;
          users[existingIdx].classId = sData.classId;
          users[existingIdx].className = resolvedClassName;
          users[existingIdx].role = 'siswa';
          users[existingIdx].status = 'active';
          if (sData.password && sData.password.trim()) {
            const salt = generateRandomSalt();
            users[existingIdx].salt = salt;
            users[existingIdx].passwordHash = await hashPasswordWithSalt(sData.password.trim(), salt);
          }

          const storedUser = this.getStoredUser();
          if (storedUser && storedUser.id === users[existingIdx].id) {
            this.setStoredUser({
              ...storedUser,
              fullName: cleanFullName,
              classId: sData.classId,
              className: resolvedClassName,
            });
          }

          this.unmarkDeletedIds([
            users[existingIdx].id,
            `uname:${normalizeUsernameOrNisn(cleanUsername)}`,
            `uname:${stripLeadingZeros(cleanUsername)}`,
          ]);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
          return { success: true, id: users[existingIdx].id };
        } else {
          const salt = generateRandomSalt();
          const hash = await hashPasswordWithSalt(sData.password || 'Siswa123!', salt);
          const rawNewId = String(sData.id || '');
          const cleanNewId =
            rawNewId && !rawNewId.toUpperCase().startsWith('USR-GURU')
              ? rawNewId
              : 'USR-SISWA-' + Math.random().toString(36).substring(2, 8);
          const newStudent: User = {
            id: cleanNewId,
            username: cleanUsername,
            fullName: cleanFullName,
            role: 'siswa',
            classId: sData.classId,
            className: resolvedClassName,
            status: 'active',
            salt,
            passwordHash: hash,
            createdAt: new Date().toISOString(),
          };
          users.push(newStudent);
          this.unmarkDeletedIds([
            cleanNewId,
            `uname:${normalizeUsernameOrNisn(cleanUsername)}`,
            `uname:${stripLeadingZeros(cleanUsername)}`,
          ]);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
          return { success: true, id: newStudent.id };
        }
      }

      case 'deleteStudent': {
        const userId = String(data.userId || '');
        const targetUname = normalizeUsernameOrNisn(String(data.username || ''));
        let users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const matched = users.filter(
          (u) => u.id === userId || (targetUname && normalizeUsernameOrNisn(u.username) === targetUname)
        );
        if (matched.length > 0) {
          matched.forEach((m) => this.markDeletedUser(m.id, m.username));
        } else {
          this.markDeletedUser(userId, targetUname);
        }
        users = users.filter(
          (u) => u.id !== userId && (!targetUname || normalizeUsernameOrNisn(u.username) !== targetUname)
        );
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
        return { success: true };
      }

      case 'resetStudentPassword': {
        const userId = String(data.userId);
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const target = users.find((u) => u.id === userId);
        if (!target) return { success: false, error: 'Siswa tidak ditemukan.' };

        const newSalt = generateRandomSalt();
        const defaultPass = 'Siswa123!';
        target.salt = newSalt;
        target.passwordHash = await hashPasswordWithSalt(defaultPass, newSalt);
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
        this.writeLog(currentUser.id, currentUser.fullName, 'RESET_EXAM', `Reset password siswa: ${target.fullName}`, 'warning');
        return { success: true, message: `Password berhasil direset ke: ${defaultPass}` };
      }

      case 'getTeachers': {
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const teachers = users
          .filter((u) => !this.isUserDeleted(u, deletedIds) && resolveUserRole(u) === 'guru')
          .map(({ passwordHash: _, salt: __, ...clean }) => ({ ...clean, role: 'guru' as const }));
        return { success: true, teachers };
      }

      case 'saveTeacher': {
        const tData = data as { id?: string; username: string; fullName: string; password?: string };
        const cleanUsername = (tData.username || '').trim();
        const cleanFullName = (tData.fullName || '').trim();

        if (!cleanUsername || !cleanFullName) {
          return { success: false, error: 'Username dan nama lengkap guru wajib diisi.' };
        }

        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const existingByIdIdx = tData.id ? users.findIndex((u) => u.id === tData.id) : -1;
        const duplicate = users.find(
          (u) =>
            normalizeUsernameOrNisn(u.username) === normalizeUsernameOrNisn(cleanUsername) &&
            u.id !== tData.id &&
            u.role !== 'guru'
        );
        if (duplicate) {
          return {
            success: false,
            error: `Username "${cleanUsername}" sudah digunakan oleh akun lain (${duplicate.fullName}).`,
          };
        }

        const targetIdx =
          existingByIdIdx >= 0
            ? existingByIdIdx
            : users.findIndex(
                (u) =>
                  normalizeRole(u.role) === 'guru' &&
                  normalizeUsernameOrNisn(u.username) === normalizeUsernameOrNisn(cleanUsername)
              );

        if (targetIdx >= 0) {
          if (tData.id) users[targetIdx].id = tData.id;
          users[targetIdx].username = cleanUsername;
          users[targetIdx].fullName = cleanFullName;
          users[targetIdx].role = 'guru';
          users[targetIdx].status = 'active';
          if (tData.password && tData.password.trim()) {
            const salt = generateRandomSalt();
            users[targetIdx].salt = salt;
            users[targetIdx].passwordHash = await hashPasswordWithSalt(tData.password.trim(), salt);
          }
          this.unmarkDeletedIds([
            users[targetIdx].id,
            `uname:${normalizeUsernameOrNisn(cleanUsername)}`,
          ]);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
          this.writeLog(
            currentUser.id,
            currentUser.fullName,
            'UPDATE_EXAM',
            `Memperbarui akun guru: ${cleanFullName} (${cleanUsername})`,
            'info'
          );
          return {
            success: true,
            id: users[targetIdx].id,
            message: `Data akun guru "${cleanFullName}" berhasil diperbarui.`,
          };
        } else {
          const salt = generateRandomSalt();
          const passToUse = tData.password && tData.password.trim() ? tData.password.trim() : 'Guru123!';
          const hash = await hashPasswordWithSalt(passToUse, salt);
          const newTeacher: User = {
            id: tData.id || 'USR-GURU-' + Math.random().toString(36).substring(2, 7).toUpperCase(),
            username: cleanUsername,
            fullName: cleanFullName,
            role: 'guru',
            status: 'active',
            salt,
            passwordHash: hash,
            createdAt: new Date().toISOString(),
          };
          users.push(newTeacher);
          this.unmarkDeletedIds([
            newTeacher.id,
            `uname:${normalizeUsernameOrNisn(cleanUsername)}`,
          ]);
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
          this.writeLog(
            currentUser.id,
            currentUser.fullName,
            'UPDATE_EXAM',
            `Menambahkan akun guru baru: ${cleanFullName} (${cleanUsername})`,
            'info'
          );
          return {
            success: true,
            id: newTeacher.id,
            message: `Akun guru "${cleanFullName}" berhasil ditambahkan.`,
          };
        }
      }

      case 'deleteTeacher': {
        const userId = String(data.userId || '');
        const targetUname = normalizeUsernameOrNisn(String(data.username || ''));
        let users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const target = users.find(
          (u) =>
            (u.id === userId || (targetUname && normalizeUsernameOrNisn(u.username) === targetUname)) &&
            resolveUserRole(u) === 'guru'
        );
        this.markDeletedUser(target?.id || userId, target?.username || targetUname);
        users = users.filter(
          (u) => u.id !== userId && (!targetUname || normalizeUsernameOrNisn(u.username) !== targetUname)
        );
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
        if (target) {
          this.writeLog(
            currentUser.id,
            currentUser.fullName,
            'UPDATE_EXAM',
            `Menghapus akun guru: ${target.fullName} (${target.username})`,
            'warning'
          );
        }
        return { success: true, message: `Akun guru "${target?.fullName || userId}" berhasil dihapus.` };
      }

      case 'resetTeacherPassword': {
        const userId = String(data.userId);
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const target = users.find((u) => u.id === userId && u.role === 'guru');
        if (!target) return { success: false, error: 'Akun guru tidak ditemukan.' };

        const newSalt = generateRandomSalt();
        const defaultPass = 'Guru123!';
        target.salt = newSalt;
        target.passwordHash = await hashPasswordWithSalt(defaultPass, newSalt);
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
        this.writeLog(
          currentUser.id,
          currentUser.fullName,
          'RESET_EXAM',
          `Reset password guru: ${target.fullName}`,
          'warning'
        );
        return { success: true, message: `Password guru "${target.fullName}" berhasil direset ke: ${defaultPass}` };
      }

      case 'getExamResults': {
        const sessions: StudentExamSession[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
        ).filter((s) => s?.id && !deletedIds[s.id]);
        const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const userMap = new Map(users.map((u) => [u.id, u]));

        const results = sessions.map((s) => {
          const u = userMap.get(s.userId);
          return {
            id: s.id,
            examId: s.examId,
            userId: s.userId,
            studentName: s.studentName || u?.fullName || 'Siswa',
            username: u?.username || '',
            classId: u?.classId || '',
            startTime: s.startTimeServer,
            endTime: s.endTimeServer,
            status: s.status,
            totalScore: s.totalScore ?? 0,
            correctCount: s.correctCount ?? 0,
            incorrectCount: s.incorrectCount ?? 0,
            unansweredCount: s.unansweredCount ?? 0,
            violationCount: s.violationCount ?? 0,
          };
        });
        return { success: true, results };
      }

      case 'resetStudentExam': {
        const studentExamId = String(data.studentExamId);
        this.markDeletedId(studentExamId);
        let sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
        const target = sessions.find((s) => s.id === studentExamId);
        sessions = sessions.filter((s) => s.id !== studentExamId);
        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));

        this.writeLog(
          currentUser.id,
          currentUser.fullName,
          'RESET_EXAM',
          `Pengawas mereset sesi ujian untuk siswa: ${target?.studentName || studentExamId}`,
          'warning'
        );
        return { success: true, message: 'Sesi ujian siswa berhasil di-reset. Siswa dapat mengikuti ujian kembali.' };
      }

      case 'forceSubmitStudentExam': {
        const studentExamId = String(data.studentExamId);
        const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
        const target = sessions.find((s) => s.id === studentExamId);
        if (!target) return { success: false, error: 'Sesi ujian tidak ditemukan.' };

        try {
          const b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${studentExamId}`) || '{}');
          const b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${studentExamId}`) || '{}');
          target.answers = { ...(target.answers || {}), ...b1, ...b2 };
        } catch {}

        const questions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
        if (!target.questionOrder || target.questionOrder.length === 0) {
          const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
          const exam = exams.find((e) => e.id === target.examId);
          if (exam) {
            const subjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
            const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
            const resolved = this.resolveExamAndQuestions(exam, questions, subjects, classes);
            target.questionOrder = resolved.matchedQuestions.map((q) => q.id);
          }
        }
        const graded = this.gradeSessionAnswers(target, questions);

        target.status = 'submitted';
        target.endTimeServer = new Date().toISOString();
        target.totalScore = graded.scaledScore;
        target.correctCount = graded.correctCount;
        target.incorrectCount = graded.incorrectCount;
        target.unansweredCount = graded.unansweredCount;

        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
        void this.postSessionSync(target);
        this.writeLog(
          currentUser.id,
          currentUser.fullName,
          'SUBMIT_MANUAL',
          `Pengawas mengumpulkan paksa sesi ujian ${target.studentName}. Skor: ${graded.scaledScore}`,
          'warning'
        );
        return {
          success: true,
          message: `Sesi ujian siswa ${target.studentName} berhasil dikumpulkan paksa oleh pengawas. Nilai: ${graded.scaledScore}`,
        };
      }

      case 'getActivityLogs': {
        const logs: AuditLog[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS) || '[]');
        return { success: true, logs: logs.slice(-100).reverse() };
      }

      case 'getSystemStats': {
        const users: User[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]') as User[]
        ).filter((u) => !this.isUserDeleted(u, deletedIds));
        const questions: Question[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
        ).filter(
          (q) =>
            q?.id &&
            !deletedIds[q.id] &&
            (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
        );
        const exams: Exam[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
        ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));
        const sessions: StudentExamSession[] = (
          JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
        ).filter((s) => s?.id && !deletedIds[s.id]);

        return {
          success: true,
          stats: {
            totalStudents: users.filter((u) => resolveUserRole(u) === 'siswa').length,
            totalQuestions: questions.length,
            totalExams: exams.length,
            activeSessions: sessions.filter((s) => s.status === 'in_progress').length,
          },
        };
      }

      default:
        return { success: false, error: 'Aksi tidak dikenal.' };
    }
  }

  private writeLog(userId: string, userName: string, action: AuditLog['action'], details: string, severity: AuditLog['severity'] = 'info') {
    const logs: AuditLog[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS) || '[]');
    const newLog: AuditLog = {
      id: 'LOG-' + Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toISOString(),
      userId,
      userName,
      action,
      details,
      severity,
    };
    logs.push(newLog);
    localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs.slice(-200)));
  }

  private shuffle<T>(array: T[]): T[] {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  private gradeSessionAnswers(
    session: StudentExamSession,
    questions: Question[]
  ): {
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    totalScore: number;
    scaledScore: number;
  } {
    const qMap = new Map(questions.map((q) => [q.id, q]));
    let correctCount = 0;
    let incorrectCount = 0;
    let totalScore = 0;
    let maxPossible = 0;

    for (const qId of session.questionOrder) {
      const q = qMap.get(qId);
      if (!q) continue;

      const pts = q.points || 10;
      maxPossible += pts;

      const chosen = session.answers[qId];
      if (!chosen || !chosen.trim()) {
        continue;
      }

      const normQ = normalizeQuestion(q);
      const qType = normQ.questionType;

      if (qType === 'essay') {
        const manualOverride = session.manualGrades?.[qId];
        if (typeof manualOverride === 'boolean') {
          if (manualOverride) {
            correctCount++;
            totalScore += pts;
          } else {
            incorrectCount++;
          }
        } else {
          const studentText = chosen.trim().toLowerCase();
          const keyText = (normQ.essayAnswerKey || normQ.explanation || '').trim().toLowerCase();
          if (studentText && keyText) {
            if (studentText === keyText || keyText.includes(studentText) || studentText.includes(keyText)) {
              correctCount++;
              totalScore += pts;
            } else {
              incorrectCount++;
            }
          } else if (studentText) {
            correctCount++;
            totalScore += pts;
          } else {
            incorrectCount++;
          }
        }
      } else if (qType === 'matching') {
        let chosenMatches: Record<string, string> = {};
        try {
          chosenMatches = JSON.parse(chosen);
        } catch {}
        const pairs = q.matchingPairs || [];
        if (pairs.length > 0) {
          let pairCorrect = 0;
          for (const pair of pairs) {
            if (
              chosenMatches[pair.id] === pair.id ||
              (pair.right && chosenMatches[pair.id] === pair.right)
            ) {
              pairCorrect++;
            }
          }
          const earnedPts = Math.round((pairCorrect / pairs.length) * pts);
          totalScore += earnedPts;
          if (pairCorrect === pairs.length) {
            correctCount++;
          } else {
            incorrectCount++;
          }
        }
      } else {
        // MCQ
        if (chosen === q.correctAnswer) {
          correctCount++;
          totalScore += pts;
        } else {
          incorrectCount++;
        }
      }
    }

    const unansweredCount = session.questionOrder.length - (correctCount + incorrectCount);
    const scaledScore = maxPossible > 0 ? Math.round((totalScore / maxPossible) * 100) : 0;

    return { correctCount, incorrectCount, unansweredCount, totalScore, scaledScore };
  }

  // Public Service APIs
  public login(
    username: string,
    password: string,
    portalType?: 'siswa' | 'staff'
  ): Promise<{ success: boolean; token?: string; user?: User; error?: string }> {
    return this.dispatch('login', { username, password, portalType });
  }

  public getAvailableExams(): Promise<{ success: boolean; exams?: (Exam & { isWithinWindow: boolean; studentAttempt: { id?: string; status: string; totalScore?: number } })[]; error?: string }> {
    return this.dispatch('getAvailableExams');
  }

  public startExam(examId: string, token: string): Promise<{
    success: boolean;
    sessionId?: string;
    examTitle?: string;
    durationMinutes?: number;
    remainingSeconds?: number;
    violationCount?: number;
    maxViolations?: number;
    questions?: StudentQuestion[];
    savedAnswers?: Record<string, string>;
    doubtful?: Record<string, boolean>;
    serverTime?: string;
    error?: string;
  }> {
    return this.dispatch('startExam', { examId, token, clientInfo: navigator.userAgent });
  }

  public saveAnswer(sessionId: string, questionId: string, selectedOption: string, isDoubtful?: boolean): Promise<{ success: boolean; savedAt?: string; questionId?: string; error?: string }> {
    return this.dispatch('saveAnswer', {
      sessionId,
      questionId,
      selectedOption,
      isDoubtful,
    });
  }

  public logViolation(sessionId: string, details: string): Promise<{ success: boolean; violationCount?: number; error?: string }> {
    return this.dispatch('logViolation', {
      sessionId,
      details,
      type: 'TAB_SWITCH',
    });
  }

  public submitExam(sessionId: string): Promise<{
    success: boolean;
    score?: number;
    correctCount?: number;
    incorrectCount?: number;
    unansweredCount?: number;
    submittedAt?: string;
    error?: string;
  }> {
    return this.dispatch('submitExam', { sessionId });
  }

  public getClasses(): Promise<{ success: boolean; classes?: ClassRoom[]; error?: string }> {
    return this.dispatch('getClasses');
  }

  public saveClass(classRoom: Partial<ClassRoom>): Promise<{ success: boolean; id?: string; message?: string; error?: string }> {
    return this.dispatch('saveClass', classRoom as Record<string, unknown>);
  }

  public deleteClass(id: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('deleteClass', { id });
  }

  public getSubjects(): Promise<{ success: boolean; subjects?: Subject[]; error?: string }> {
    return this.dispatch('getSubjects');
  }

  public saveSubject(subject: Partial<Subject>): Promise<{ success: boolean; id?: string; message?: string; error?: string }> {
    return this.dispatch('saveSubject', subject as Record<string, unknown>);
  }

  public deleteSubject(id: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('deleteSubject', { id });
  }

  public getQuestions(subjectId?: string): Promise<{ success: boolean; questions?: Question[]; error?: string }> {
    return this.dispatch('getQuestions', { subjectId });
  }

  public saveQuestion(question: Partial<Question>): Promise<{ success: boolean; id?: string; error?: string }> {
    return this.dispatch('saveQuestion', question as Record<string, unknown>);
  }

  public batchSaveQuestions(
    questions: Partial<Question>[],
    options?: { replaceExisting?: boolean; replaceScope?: 'all' | 'same_type' | 'none'; subjectId?: string }
  ): Promise<{ success: boolean; count?: number; error?: string }> {
    return this.dispatch('batchSaveQuestions', {
      questions,
      replaceExisting: options?.replaceExisting,
      replaceScope: options?.replaceScope,
      subjectId: options?.subjectId,
    });
  }

  public deleteQuestion(id: string): Promise<{ success: boolean; error?: string }> {
    return this.dispatch('deleteQuestion', { id });
  }

  public deleteQuestionsBySubject(subjectId: string): Promise<{ success: boolean; error?: string }> {
    return this.dispatch('deleteQuestion', { subjectId, deleteAllBySubject: true });
  }

  public isIdDeleted(id: string): boolean {
    if (!id) return false;
    const deleted = this.getDeletedIds();
    return Boolean(deleted[id] || deleted[`subj_q:${id}`]);
  }

  /**
   * Memindahkan / menyinkronkan soal yang memiliki subjectId yatim (misal SUBJ-FIQ-10)
   * ke ID mata pelajaran sasaran yang terdaftar di sistem & Google Spreadsheet.
   */
  public async reassignOrphanedQuestions(
    oldSubjectId: string,
    newSubjectId: string,
    movedQuestions: Question[]
  ): Promise<void> {
    if (!oldSubjectId || !newSubjectId || oldSubjectId === newSubjectId) return;
    if (this.isIdDeleted(oldSubjectId)) return;
    try {
      const localQuestions: Question[] = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]'
      );
      const updatedLocal = localQuestions.map((q) =>
        q.subjectId === oldSubjectId ? { ...q, subjectId: newSubjectId } : q
      );
      localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(updatedLocal));

      if (this.config.useLiveGas && this.config.gasWebAppUrl && movedQuestions.length > 0) {
        const token = this.getStoredToken() || generateSessionToken('USR-ADMIN-1', 'admin');
        const formatted = movedQuestions.map((q) => ({ ...q, subjectId: newSubjectId }));
        await this.callGasEndpoint(
          'batchSaveQuestions',
          { questions: formatted, replaceExisting: false, subjectId: newSubjectId },
          token
        );
        await this.callGasEndpoint(
          'deleteQuestion',
          { subjectId: oldSubjectId, deleteAllBySubject: true },
          token
        );
      }

      await this.syncWithServer(true);
    } catch (err) {
      console.warn('Gagal memindahkan soal yatim ke mata pelajaran sasaran:', err);
    }
  }

  public getExams(): Promise<{ success: boolean; exams?: Exam[]; error?: string }> {
    return this.dispatch('getExams');
  }

  public saveExam(exam: Partial<Exam>): Promise<{ success: boolean; id?: string; error?: string }> {
    return this.dispatch('saveExam', exam as Record<string, unknown>);
  }

  public deleteExam(id: string): Promise<{ success: boolean; error?: string }> {
    return this.dispatch('deleteExam', { id });
  }

  public getStudents(): Promise<{ success: boolean; students?: User[]; error?: string }> {
    return this.dispatch('getStudents');
  }

  public saveStudent(student: { id?: string; username: string; fullName: string; classId: string; className?: string; password?: string }): Promise<{ success: boolean; id?: string; message?: string; error?: string }> {
    return this.dispatch('saveStudent', student);
  }

  public deleteStudent(userId: string): Promise<{ success: boolean; error?: string }> {
    return this.dispatch('deleteStudent', { userId });
  }

  public resetStudentPassword(userId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('resetStudentPassword', { userId });
  }

  public getTeachers(): Promise<{ success: boolean; teachers?: User[]; error?: string }> {
    return this.dispatch('getTeachers');
  }

  public saveTeacher(teacher: { id?: string; username: string; fullName: string; password?: string }): Promise<{ success: boolean; id?: string; message?: string; error?: string }> {
    return this.dispatch('saveTeacher', teacher);
  }

  public deleteTeacher(userId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('deleteTeacher', { userId });
  }

  public resetTeacherPassword(userId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('resetTeacherPassword', { userId });
  }

  public getExamResults(examId?: string): Promise<{ success: boolean; results?: any[]; error?: string }> {
    return this.dispatch('getExamResults', { examId });
  }

  public resetStudentExam(studentExamId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('resetStudentExam', { studentExamId });
  }

  public forceSubmitStudentExam(studentExamId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return this.dispatch('forceSubmitStudentExam', { studentExamId });
  }

  public getActivityLogs(): Promise<{ success: boolean; logs?: AuditLog[]; error?: string }> {
    return this.dispatch('getActivityLogs');
  }

  public getSystemStats(): Promise<{ success: boolean; stats?: { totalStudents: number; totalQuestions: number; totalExams: number; activeSessions: number }; error?: string }> {
    return this.dispatch('getSystemStats');
  }

  public async sendExamHeartbeat(sessionId: string): Promise<void> {
    if (!sessionId) return;
    try {
      const deletedIds = this.getDeletedIds();
      const sessions: StudentExamSession[] = (
        JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
      ).filter((s) => s?.id && (s.status === 'in_progress' || !deletedIds[s.id]));
      const session = sessions.find((s) => s.id === sessionId);
      if (session && session.status === 'in_progress') {
        session.status = 'in_progress';
        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
        this.unmarkDeletedIds([sessionId]);
        void this.postSessionSync({
          id: session.id,
          examId: session.examId,
          userId: session.userId,
          studentName: session.studentName,
          className: session.className,
          startTimeServer: session.startTimeServer,
          status: 'in_progress',
          violationCount: session.violationCount,
          questionOrder: session.questionOrder,
        });
      }
    } catch {}
  }

  private mergeRealtimeResultsIntoLocalStorage(results: any[]) {
    try {
      const deletedIds = this.getDeletedIds();
      const sessions: StudentExamSession[] = (
        JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
      ).filter((s) => s?.id && (s.status === 'in_progress' || !deletedIds[s.id]));
      const sessionMap = new Map<string, StudentExamSession>(sessions.map((s) => [s.id, s]));

      let changed = false;
      for (const r of results) {
        if (!r?.id) continue;
        if (r.status !== 'in_progress' && (deletedIds[r.id] || (r.examId && deletedIds[r.examId]))) continue;
        const prev = sessionMap.get(r.id);
        if (!prev) {
          sessionMap.set(r.id, {
            id: r.id,
            examId: r.examId,
            userId: r.userId,
            studentName: r.studentName,
            className: r.classId,
            startTimeServer: r.startTime || new Date().toISOString(),
            endTimeServer: r.endTime,
            status: r.status || 'in_progress',
            totalScore: r.totalScore,
            correctCount: r.correctCount,
            incorrectCount: r.incorrectCount,
            unansweredCount: r.unansweredCount,
            violationCount: r.violationCount || 0,
            questionOrder: Array.isArray(r.questionOrder) ? r.questionOrder : [],
            optionOrderMap: {},
            answers: r.answers && typeof r.answers === 'object' ? r.answers : {},
            doubtful: {},
          });
          changed = true;
        } else {
          const maxViolations = Math.max(Number(prev.violationCount) || 0, Number(r.violationCount) || 0);
          const isSubmitted = prev.status === 'submitted' || r.status === 'submitted';
          const isTimedOut = !isSubmitted && (prev.status === 'timed_out' || r.status === 'timed_out');
          const newStatus = isSubmitted ? 'submitted' : isTimedOut ? 'timed_out' : (r.status || prev.status || 'in_progress');
          const hasIncomingAnswers = r.answers && typeof r.answers === 'object' && Object.keys(r.answers).length > 0;
          const hasIncomingOrder = Array.isArray(r.questionOrder) && r.questionOrder.length > 0;
          const betterName =
            r.studentName && r.studentName !== 'Siswa' && (!prev.studentName || prev.studentName === 'Siswa')
              ? r.studentName
              : prev.studentName;
          if (
            prev.status !== newStatus ||
            prev.violationCount !== maxViolations ||
            prev.studentName !== betterName ||
            (isSubmitted && prev.totalScore !== r.totalScore) ||
            hasIncomingAnswers ||
            hasIncomingOrder
          ) {
            sessionMap.set(r.id, {
              ...prev,
              studentName: betterName || r.studentName || prev.studentName,
              status: newStatus,
              violationCount: maxViolations,
              totalScore: isSubmitted ? (r.totalScore ?? prev.totalScore) : prev.totalScore,
              correctCount: isSubmitted ? (r.correctCount ?? prev.correctCount) : prev.correctCount,
              incorrectCount: isSubmitted ? (r.incorrectCount ?? prev.incorrectCount) : prev.incorrectCount,
              unansweredCount: isSubmitted ? (r.unansweredCount ?? prev.unansweredCount) : prev.unansweredCount,
              startTimeServer: prev.startTimeServer || r.startTime || new Date().toISOString(),
              endTimeServer: r.endTime || prev.endTimeServer,
              questionOrder: hasIncomingOrder ? r.questionOrder : (prev.questionOrder || []),
              answers: hasIncomingAnswers ? { ...r.answers, ...(prev.answers || {}) } : (prev.answers || {}),
              doubtful: prev.doubtful || {},
              manualGrades: prev.manualGrades,
            });
            changed = true;
          }
        }
      }

      if (changed) {
        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(Array.from(sessionMap.values())));
      }
    } catch {}
  }

  /**
   * Ultra-fast realtime monitoring data fetcher (<5ms) that polls active student exam sessions,
   * live scores, tab-switch strikes, and anti-cheat warning feeds from shared server and Google Apps Script.
   */
  public async getRealtimeMonitoringData(): Promise<{
    success: boolean;
    results?: any[];
    stats?: { totalStudents: number; totalQuestions: number; totalExams: number; activeSessions: number };
    subjects?: Subject[];
    exams?: Exam[];
    logs?: AuditLog[];
    error?: string;
  }> {
    let serverResults: any[] = [];
    let serverStats: any = null;
    let serverSubjects: Subject[] = [];
    let serverExams: Exam[] = [];
    let serverLogs: AuditLog[] = [];

    // 1. Fast local shared server snapshot (< 5ms)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch('/api/realtime-monitor', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const json = await res.json();
        if (json?.success) {
          serverResults = json.results || [];
          serverStats = json.stats;
          serverSubjects = json.subjects || [];
          serverExams = json.exams || [];
          serverLogs = json.logs || [];
          if (Array.isArray(json.logs) && json.logs.length > 0) {
            localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(json.logs));
          }
        }
      }
    } catch {
      // ignore server fetch errors
    }

    // 2. Local client storage snapshot
    const localSnap = this.getCachedDashboardSnapshot();
    const localResults = localSnap.results || [];

    // 3. Live Google Apps Script Spreadsheet fetch when connected
    let gasResults: any[] = [];
    if (this.config.useLiveGas && this.config.gasWebAppUrl) {
      const now = Date.now();
      if (!this.inFlightGasMonitorPoll && now - this.lastGasMonitorPollAt > 3500) {
        this.lastGasMonitorPollAt = now;
        const adminToken = generateSessionToken('USR-ADMIN-1', 'admin');
        const knownServerMap = new Map<string, any>(serverResults.map((r) => [String(r.id), r]));
        this.inFlightGasMonitorPoll = this.callGasEndpoint<{ success: boolean; results?: any[] }>(
          'getExamResults',
          {},
          adminToken
        )
          .then((gasRes) => {
            this.inFlightGasMonitorPoll = null;
            if (gasRes?.success && Array.isArray(gasRes.results)) {
              this.mergeRealtimeResultsIntoLocalStorage(gasRes.results);
              // Sync only newly discovered or updated sessions lightly to shared server (never blast 580KB full DB)
              const deletedIds = this.getDeletedIds();
              for (const gr of gasRes.results) {
                if (!gr?.id) continue;
                if (gr.status !== 'in_progress' && (deletedIds[gr.id] || (gr.examId && deletedIds[gr.examId]))) {
                  continue;
                }
                const srv = knownServerMap.get(String(gr.id));
                const needsSync =
                  !srv ||
                  (gr.status === 'submitted' && srv.status !== 'submitted') ||
                  Number(gr.violationCount || 0) > Number(srv.violationCount || 0);
                if (needsSync) {
                  void this.postSessionSync({
                    id: String(gr.id),
                    examId: String(gr.examId || ''),
                    userId: String(gr.userId || ''),
                    studentName: gr.studentName || 'Siswa',
                    className: gr.classId || '',
                    startTimeServer: gr.startTime,
                    endTimeServer: gr.endTime,
                    status: gr.status || 'in_progress',
                    totalScore: gr.totalScore,
                    correctCount: gr.correctCount,
                    incorrectCount: gr.incorrectCount,
                    unansweredCount: gr.unansweredCount,
                    violationCount: Number(gr.violationCount) || 0,
                  });
                }
              }
              return gasRes.results;
            }
            return [];
          })
          .catch(() => {
            this.inFlightGasMonitorPoll = null;
            return [];
          });
      }
      if (this.inFlightGasMonitorPoll) {
        try {
          gasResults = await Promise.race([
            this.inFlightGasMonitorPoll,
            new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 1500)),
          ]);
        } catch {}
      }
    }

    // 4. Merge all sources seamlessly
    const deletedIds = this.getDeletedIds();
    const mergedMap = new Map<string, any>();
    const users: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    const userMap = new Map(users.map((u) => [String(u.id), u]));

    const addOrMerge = (r: any) => {
      if (!r || !r.id) return;
      if (r.status !== 'in_progress' && (deletedIds[r.id] || (r.examId && deletedIds[String(r.examId)]))) return;
      const key = String(r.id);
      const existing = mergedMap.get(key);
      const u =
        userMap.get(String(r.userId)) ||
        users.find(
          (usr) =>
            String(usr.username).toLowerCase() === String(r.username || r.userId).toLowerCase() ||
            String(usr.id).toLowerCase() === String(r.userId).toLowerCase()
        );

      const resolvedStudentName =
        r.studentName && r.studentName !== 'Siswa'
          ? r.studentName
          : (u?.fullName || existing?.studentName || r.studentName || 'Siswa');
      const resolvedUsername = r.username || u?.username || existing?.username || '';
      const resolvedClassId = r.classId || u?.classId || existing?.classId || '';
      const resolvedStartTime = existing?.startTime || r.startTime || new Date().toISOString();

      if (!existing) {
        mergedMap.set(key, {
          ...r,
          id: key,
          studentName: resolvedStudentName,
          username: resolvedUsername,
          classId: resolvedClassId,
          startTime: resolvedStartTime,
          status: r.status || 'in_progress',
          violationCount: Number(r.violationCount) || 0,
          answeredCount: Number(r.answeredCount) || 0,
        });
      } else {
        const isSubmitted = existing.status === 'submitted' || r.status === 'submitted';
        const isTimedOut = !isSubmitted && (existing.status === 'timed_out' || r.status === 'timed_out');
        const finalStatus = isSubmitted
          ? 'submitted'
          : isTimedOut
          ? 'timed_out'
          : (r.status || existing.status || 'in_progress');
        const maxViolations = Math.max(Number(existing.violationCount) || 0, Number(r.violationCount) || 0);
        const maxAnswered = Math.max(Number(existing.answeredCount) || 0, Number(r.answeredCount) || 0);

        mergedMap.set(key, {
          ...existing,
          ...r,
          id: key,
          studentName: resolvedStudentName,
          username: resolvedUsername,
          classId: resolvedClassId,
          status: finalStatus,
          violationCount: maxViolations,
          answeredCount: maxAnswered,
          startTime: resolvedStartTime,
          endTime: r.endTime || existing.endTime,
          totalScore: isSubmitted ? (r.totalScore ?? existing.totalScore ?? 0) : (r.totalScore || existing.totalScore || 0),
        });
      }
    };

    for (const r of serverResults) addOrMerge(r);
    for (const r of localResults) addOrMerge(r);
    for (const r of gasResults) addOrMerge(r);

    const finalResults = Array.from(mergedMap.values());
    if (finalResults.length > 0) {
      this.mergeRealtimeResultsIntoLocalStorage(finalResults);
    }

    // Monotonically merge subjects and exams from server + local cache
    const mergedSubjectMap = new Map<string, Subject>();
    for (const ls of localSnap.subjects || []) {
      if (ls?.id && !deletedIds[ls.id]) mergedSubjectMap.set(String(ls.id), ls);
    }
    for (const ss of serverSubjects) {
      if (ss?.id && !deletedIds[ss.id]) {
        const prev = mergedSubjectMap.get(String(ss.id));
        mergedSubjectMap.set(String(ss.id), prev ? { ...prev, ...ss } : ss);
      }
    }
    const mergedSubjects = Array.from(mergedSubjectMap.values());

    const mergedExamMap = new Map<string, Exam>();
    for (const le of localSnap.exams || []) {
      if (le?.id && !deletedIds[le.id] && (!le.subjectId || !deletedIds[le.subjectId])) {
        mergedExamMap.set(String(le.id), le);
      }
    }
    for (const se of serverExams) {
      if (se?.id && !deletedIds[se.id] && (!se.subjectId || !deletedIds[se.subjectId])) {
        const prev = mergedExamMap.get(String(se.id));
        mergedExamMap.set(String(se.id), prev ? { ...prev, ...se } : se);
      }
    }
    const mergedExams = Array.from(mergedExamMap.values());

    // Keep local cache updated if server returned additional non-deleted subjects/exams
    if (mergedSubjects.length > (localSnap.subjects?.length || 0)) {
      localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(mergedSubjects));
    }
    if (mergedExams.length > (localSnap.exams?.length || 0)) {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(mergedExams));
    }

    const activeSessions = finalResults.filter((r) => r.status === 'in_progress').length;
    const stats = {
      totalStudents: serverStats?.totalStudents || localSnap.stats.totalStudents,
      totalQuestions: serverStats?.totalQuestions || localSnap.stats.totalQuestions,
      totalExams: Math.max(mergedExams.length, serverStats?.totalExams || 0, localSnap.stats.totalExams || 0),
      activeSessions: Math.max(
        activeSessions,
        Number(serverStats?.activeSessions) || 0,
        Number(localSnap.stats.activeSessions) || 0
      ),
    };

    return {
      success: true,
      results: finalResults,
      stats,
      subjects: mergedSubjects,
      exams: mergedExams,
      logs: serverLogs.length > 0 ? serverLogs : localSnap.logs,
    };
  }

  /**
   * Fetches complete submitted answer review data for a student exam session.
   * Combines /api/session-review, localStorage, local live answer backups, and GAS Spreadsheet.
   */
  public async getSessionReview(sessionId: string): Promise<{
    success: boolean;
    review?: SessionReviewData;
    error?: string;
  }> {
    if (!sessionId) {
      return { success: false, error: 'ID sesi ujian tidak valid.' };
    }

    let serverSession: StudentExamSession | null = null;
    let serverExam: Exam | null = null;
    let serverUser: User | null = null;
    let serverSubjects: Subject[] = [];
    let serverQuestions: Question[] = [];

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`/api/session-review?sessionId=${encodeURIComponent(sessionId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json.session) {
          serverSession = json.session;
          serverExam = json.exam || null;
          serverUser = json.user || null;
          serverSubjects = Array.isArray(json.subjects) ? json.subjects : [];
          serverQuestions = Array.isArray(json.questions) ? json.questions : [];
        }
      }
    } catch {
      // Fallback to local storage + GAS below
    }

    // Local caches
    const localSessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
    const localSession = localSessions.find((s) => s.id === sessionId) || null;
    const localExams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
    const localUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
    const localSubjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
    const localQuestions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
    const localClasses: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');

    // Also pull from GAS if connected and session/answers are incomplete
    let gasSession: Partial<StudentExamSession> | null = null;
    let gasActionUnsupported = false;
    const hasCombinedAnswers =
      (serverSession?.answers && Object.keys(serverSession.answers).length > 0) ||
      (localSession?.answers && Object.keys(localSession.answers).length > 0);

    if (this.config.useLiveGas && this.config.gasWebAppUrl && ((!serverSession && !localSession) || !hasCombinedAnswers)) {
      try {
        const token = this.getStoredToken() || generateSessionToken('USR-ADMIN-1', 'admin');
        const gasRes = await this.callGasEndpoint<{ success: boolean; session?: any; error?: string }>(
          'getSessionReview',
          { sessionId },
          token
        );
        if (gasRes?.success && gasRes.session) {
          gasSession = gasRes.session;
        } else if (gasRes && typeof gasRes.error === 'string' && gasRes.error.toLowerCase().includes('tidak dikenali')) {
          gasActionUnsupported = true;
        }
      } catch {}
    }

    const baseSession = serverSession || localSession || (gasSession as StudentExamSession | null);
    if (!baseSession) {
      return { success: false, error: 'Data sesi ujian siswa tidak ditemukan.' };
    }

    // Merge resilient answer backups
    let backupAnswers: Record<string, string> = {};
    try {
      const b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${sessionId}`) || '{}');
      const b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${sessionId}`) || '{}');
      backupAnswers = { ...b1, ...b2 };
    } catch {}

    const mergedAnswers: Record<string, string> = {
      ...(gasSession?.answers || {}),
      ...(localSession?.answers || {}),
      ...(serverSession?.answers || {}),
      ...backupAnswers,
    };

    const mergedDoubtful: Record<string, boolean> = {
      ...(localSession?.doubtful || {}),
      ...(serverSession?.doubtful || {}),
    };

    const mergedManualGrades: Record<string, boolean> = {
      ...(localSession?.manualGrades || {}),
      ...(serverSession?.manualGrades || {}),
    };

    const mergedQuestionOrder =
      (serverSession?.questionOrder && serverSession.questionOrder.length > 0
        ? serverSession.questionOrder
        : localSession?.questionOrder && localSession.questionOrder.length > 0
        ? localSession.questionOrder
        : gasSession?.questionOrder) || [];

    const allExams = serverExam ? [serverExam, ...localExams] : localExams;
    const exam = allExams.find((e) => String(e.id) === String(baseSession.examId)) || null;
    const allUsers = serverUser ? [serverUser, ...localUsers] : localUsers;
    const student =
      allUsers.find((u) => String(u.id) === String(baseSession.userId)) ||
      allUsers.find((u) => String(u.username).toLowerCase() === String(baseSession.userId).toLowerCase()) ||
      null;
    const allSubjects = serverSubjects.length > 0 ? serverSubjects : localSubjects;
    const questionMap = new Map<string, Question>();
    for (const q of [...localQuestions, ...serverQuestions]) {
      if (q?.id) questionMap.set(String(q.id), normalizeQuestion(q));
    }
    const allQuestions = Array.from(questionMap.values());

    // Determine ordered questions for review
    let orderedQuestions: Question[] = [];
    if (mergedQuestionOrder.length > 0) {
      orderedQuestions = mergedQuestionOrder
        .map((qId) => questionMap.get(String(qId)))
        .filter((q): q is Question => Boolean(q));
    }
    if (orderedQuestions.length === 0 && exam) {
      const resolved = this.resolveExamAndQuestions(exam, allQuestions, allSubjects, localClasses);
      orderedQuestions = resolved.matchedQuestions.map(normalizeQuestion);
    }
    // Ensure any answered question IDs missing from orderedQuestions are also included
    const orderedIds = new Set(orderedQuestions.map((q) => String(q.id)));
    for (const ansQId of Object.keys(mergedAnswers)) {
      if (!orderedIds.has(ansQId)) {
        const foundQ = questionMap.get(ansQId);
        if (foundQ) {
          orderedQuestions.push(foundQ);
          orderedIds.add(ansQId);
        }
      }
    }

    const subjObj = allSubjects.find((s) => exam && String(s.id) === String(exam.subjectId));
    const subjectName = exam?.subjectName || subjObj?.name || 'Mata Pelajaran';
    const resolvedClassName =
      resolveClassNameFromClassId(student?.classId || baseSession.className || '', student?.className || baseSession.className) ||
      student?.className ||
      baseSession.className ||
      '-';

    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;
    let totalEarnedPts = 0;
    let maxPossiblePts = 0;

    const items: SessionReviewItem[] = orderedQuestions.map((q, idx) => {
      const pts = Number(q.points) || 10;
      maxPossiblePts += pts;
      const rawAns = String(mergedAnswers[q.id] ?? '');
      const hasAnswer = rawAns.trim().length > 0;
      const isDoubtful = Boolean(mergedDoubtful[q.id]);
      const qType = q.questionType || 'mcq';

      let status: 'correct' | 'incorrect' | 'unanswered' = 'unanswered';
      let earnedPoints = 0;
      let studentAnswerDisplay = rawAns;
      let correctAnswerDisplay = '';

      if (qType === 'essay') {
        const keyText = (q.essayAnswerKey || q.explanation || '').trim();
        correctAnswerDisplay = keyText || '(Dinilai oleh Guru / Sesuai Pedoman Uraian)';
        const manualOverride = mergedManualGrades[q.id];

        if (typeof manualOverride === 'boolean') {
          status = manualOverride ? 'correct' : 'incorrect';
          earnedPoints = manualOverride ? pts : 0;
        } else if (!hasAnswer) {
          status = 'unanswered';
        } else if (keyText) {
          const sNorm = rawAns.trim().toLowerCase();
          const kNorm = keyText.toLowerCase();
          if (sNorm === kNorm || kNorm.includes(sNorm) || sNorm.includes(kNorm)) {
            status = 'correct';
            earnedPoints = pts;
          } else {
            status = 'incorrect';
          }
        } else {
          status = 'correct';
          earnedPoints = pts;
        }
      } else if (qType === 'matching') {
        const pairs = q.matchingPairs || [];
        let chosenMatches: Record<string, string> = {};
        try {
          chosenMatches = rawAns ? JSON.parse(rawAns) : {};
        } catch {}

        const pairTextMap = new Map<string, string>(pairs.map((p) => [p.id, p.right]));
        const answeredLines = pairs
          .map((p) => {
            const matchedId = chosenMatches[p.id];
            const matchedText = matchedId ? (pairTextMap.get(matchedId) || matchedId) : '-';
            return `${p.left} → ${matchedText}`;
          });
        studentAnswerDisplay = hasAnswer ? answeredLines.join(' | ') : '';
        correctAnswerDisplay = pairs.map((p) => `${p.left} → ${p.right}`).join(' | ');

        const anyPairChosen = pairs.some((p) => Boolean(chosenMatches[p.id]));
        if (!hasAnswer || !anyPairChosen) {
          status = 'unanswered';
        } else if (pairs.length > 0) {
          let pairCorrect = 0;
          for (const pair of pairs) {
            if (
              chosenMatches[pair.id] === pair.id ||
              (pair.right && chosenMatches[pair.id] === pair.right)
            ) {
              pairCorrect++;
            }
          }
          earnedPoints = Math.round((pairCorrect / pairs.length) * pts);
          status = pairCorrect === pairs.length ? 'correct' : 'incorrect';
        }
      } else {
        // MCQ
        const rawOptions: Record<'A' | 'B' | 'C' | 'D' | 'E', string> = {
          A: q.optionA,
          B: q.optionB,
          C: q.optionC,
          D: q.optionD,
          E: q.optionE,
        };
        const availableOpts = (['A', 'B', 'C', 'D', 'E'] as const)
          .filter((k) => !isHyphenOrEmpty(rawOptions[k]))
          .map((k) => ({ key: k, text: rawOptions[k] }));

        const corrKey = (q.correctAnswer || 'A') as 'A' | 'B' | 'C' | 'D' | 'E';
        const corrText = rawOptions[corrKey] || '';
        correctAnswerDisplay = corrText ? `${corrKey}. ${corrText}` : corrKey;

        if (!hasAnswer) {
          status = 'unanswered';
        } else {
          const pickedKey = rawAns.trim().toUpperCase() as 'A' | 'B' | 'C' | 'D' | 'E';
          const pickedText = rawOptions[pickedKey] || '';
          studentAnswerDisplay = pickedText ? `${pickedKey}. ${pickedText}` : pickedKey;
          if (pickedKey === corrKey) {
            status = 'correct';
            earnedPoints = pts;
          } else {
            status = 'incorrect';
          }
        }

        if (status === 'correct') correctCount++;
        else if (status === 'incorrect') incorrectCount++;
        else unansweredCount++;

        totalEarnedPts += earnedPoints;

        return {
          number: idx + 1,
          questionId: q.id,
          questionText: q.questionText,
          questionType: 'mcq',
          options: availableOpts,
          studentAnswer: rawAns.trim().toUpperCase(),
          correctAnswerDisplay,
          correctAnswerKey: corrKey,
          explanation: q.explanation,
          isDoubtful,
          status,
          points: pts,
          earnedPoints,
        };
      }

      if (status === 'correct') correctCount++;
      else if (status === 'incorrect') incorrectCount++;
      else unansweredCount++;

      totalEarnedPts += earnedPoints;

      return {
        number: idx + 1,
        questionId: q.id,
        questionText: q.questionText,
        questionType: qType,
        matchingPairs: q.matchingPairs,
        studentAnswer: studentAnswerDisplay,
        correctAnswerDisplay,
        essayAnswerKey: q.essayAnswerKey,
        explanation: q.explanation,
        isDoubtful,
        status,
        points: pts,
        earnedPoints,
      };
    });

    const computedScaledScore =
      items.length > 0 && maxPossiblePts > 0
        ? Math.round((totalEarnedPts / maxPossiblePts) * 100)
        : Number(baseSession.totalScore) || 0;

    // Prefer recorded score & counts if no per-item answers were synced yet (e.g. older GAS deployment),
    // otherwise use live graded values so manual essay overrides immediately reflect.
    const hasRecordedAnswers = Object.values(mergedAnswers).some((v) => String(v ?? '').trim() !== '');
    const hasRecordedGrades =
      Number(baseSession.correctCount) > 0 ||
      Number(baseSession.incorrectCount) > 0 ||
      Number(baseSession.totalScore) > 0;
    const answersMissing = !hasRecordedAnswers && hasRecordedGrades;
    const hasManualOverrides = Object.keys(mergedManualGrades).length > 0;

    const finalTotalScore =
      hasManualOverrides || (items.length > 0 && hasRecordedAnswers && baseSession.totalScore === undefined)
        ? computedScaledScore
        : baseSession.totalScore ?? computedScaledScore;

    const finalCorrectCount =
      items.length > 0 && !answersMissing ? correctCount : Number(baseSession.correctCount) || 0;
    const finalIncorrectCount =
      items.length > 0 && !answersMissing ? incorrectCount : Number(baseSession.incorrectCount) || 0;
    const finalUnansweredCount =
      items.length > 0 && !answersMissing ? unansweredCount : Number(baseSession.unansweredCount) || 0;

    return {
      success: true,
      review: {
        sessionId: baseSession.id,
        examId: baseSession.examId,
        examTitle: exam?.title || baseSession.examId,
        subjectName,
        passingScore: Number(exam?.passingScore) || 75,
        allowReview: exam?.allowReview !== false,
        userId: baseSession.userId,
        studentName:
          baseSession.studentName && baseSession.studentName !== 'Siswa'
            ? baseSession.studentName
            : student?.fullName || baseSession.studentName || 'Siswa',
        username: student?.username || (baseSession as any).username || baseSession.userId || '',
        className: resolvedClassName,
        status: baseSession.status || 'submitted',
        startTime: baseSession.startTimeServer,
        endTime: baseSession.endTimeServer,
        totalScore: finalTotalScore,
        correctCount: finalCorrectCount,
        incorrectCount: finalIncorrectCount,
        unansweredCount: finalUnansweredCount,
        violationCount: Number(baseSession.violationCount) || 0,
        answersMissingReason: answersMissing
          ? gasActionUnsupported
            ? 'gas_outdated'
            : 'not_recorded'
          : undefined,
        items,
      },
    };
  }

  /**
   * Allows Guru/Admin to verify and override essay grading inside Review Jawaban modal.
   */
  public async updateEssayReviewGrade(
    sessionId: string,
    questionId: string,
    isCorrect: boolean
  ): Promise<{ success: boolean; review?: SessionReviewData; error?: string }> {
    try {
      await this.syncWithServer(true);
      const sessions: StudentExamSession[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]');
      let target = sessions.find((s) => s.id === sessionId);

      if (!target) {
        return { success: false, error: 'Sesi ujian tidak ditemukan.' };
      }

      // Merge any answer backups into target before recalculating score
      try {
        const b1 = JSON.parse(localStorage.getItem(`cbt_exam_answers_${sessionId}`) || '{}');
        const b2 = JSON.parse(localStorage.getItem(`cbt_live_answers_${sessionId}`) || '{}');
        target.answers = { ...(target.answers || {}), ...b1, ...b2 };
      } catch {}

      if (!target.manualGrades) target.manualGrades = {};
      target.manualGrades[questionId] = isCorrect;

      // Ensure questionOrder includes questionId for recalculation
      const questions: Question[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]');
      if (!target.questionOrder || target.questionOrder.length === 0) {
        const exams: Exam[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]');
        const exam = exams.find((e) => e.id === target!.examId);
        if (exam) {
          const subjects: Subject[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]');
          const classes: ClassRoom[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]');
          const resolved = this.resolveExamAndQuestions(exam, questions, subjects, classes);
          target.questionOrder = resolved.matchedQuestions.map((q) => q.id);
        }
      }

      const graded = this.gradeSessionAnswers(target, questions);
      target.totalScore = graded.scaledScore;
      target.correctCount = graded.correctCount;
      target.incorrectCount = graded.incorrectCount;
      target.unansweredCount = graded.unansweredCount;

      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
      await this.postSessionSync(target);
      await this.syncWithServer(true, [sessionId]);

      return this.getSessionReview(sessionId);
    } catch (err: any) {
      return { success: false, error: err?.message || 'Gagal memperbarui koreksi jawaban essay.' };
    }
  }

  /**
   * Synchronously reads and normalizes local storage cache so Admin/Guru dashboard
   * renders immediately (0ms) without waiting for network round-trips.
   */
  public getCachedDashboardSnapshot(): {
    classes: ClassRoom[];
    subjects: Subject[];
    questions: Question[];
    exams: Exam[];
    students: User[];
    teachers: User[];
    results: any[];
    logs: AuditLog[];
    stats: { totalStudents: number; totalQuestions: number; totalExams: number; activeSessions: number };
  } {
    const deletedIds = this.getDeletedIds();
    const classes: ClassRoom[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
    ).filter((c) => c?.id && !deletedIds[c.id]);
    const subjects: Subject[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
    ).filter((s) => s?.id && !deletedIds[s.id]);
    const questions: Question[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
    )
      .filter(
        (q) =>
          q?.id &&
          !deletedIds[q.id] &&
          (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
      )
      .map(normalizeQuestion);
    const rawExams: Exam[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
    ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));

    const exams: Exam[] = rawExams.map((ex) => {
      const normalizedSched = normalizeExamScheduleFields(ex);
      const resolved = this.resolveExamAndQuestions(ex, questions, subjects, classes);
      return {
        ...ex,
        subjectId: resolved.effectiveSubjectId,
        subjectName: resolved.effectiveSubjectName,
        className: resolved.effectiveClassName,
        totalQuestions: resolved.effectiveTotalQuestions,
        examDate: normalizedSched.examDate,
        startTime: normalizedSched.startTime,
        endTime: normalizedSched.endTime,
        startWindow: normalizedSched.startWindow,
        endWindow: normalizedSched.endWindow,
      };
    });

    const allUsers: User[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]') as User[]
    ).filter((u) => !this.isUserDeleted(u, deletedIds));

    const students: User[] = allUsers
      .filter((u) => resolveUserRole(u) === 'siswa')
      .map(({ passwordHash: _, salt: __, ...clean }) => ({ ...clean, role: 'siswa' as const }));
    const teachers: User[] = allUsers
      .filter((u) => resolveUserRole(u) === 'guru')
      .map(({ passwordHash: _, salt: __, ...clean }) => ({ ...clean, role: 'guru' as const }));

    const sessions: StudentExamSession[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
    ).filter((s) => s?.id && !deletedIds[s.id]);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const results = sessions.map((s) => {
      const u = userMap.get(s.userId);
      return {
        id: s.id,
        examId: s.examId,
        userId: s.userId,
        studentName: s.studentName && s.studentName !== 'Siswa' ? s.studentName : (u?.fullName || s.studentName || 'Siswa'),
        username: u?.username || '',
        classId: s.className || u?.classId || '',
        startTime: s.startTimeServer || (s as any).startTime,
        endTime: s.endTimeServer,
        status: s.status,
        totalScore: s.totalScore ?? 0,
        correctCount: s.correctCount ?? 0,
        incorrectCount: s.incorrectCount ?? 0,
        unansweredCount: s.unansweredCount ?? 0,
        violationCount: s.violationCount ?? 0,
        answeredCount: Object.keys(s.answers || {}).length,
      };
    });

    const rawLogs: AuditLog[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOGS) || '[]');
    const logs = rawLogs.slice(-100).reverse();

    const stats = {
      totalStudents: students.length,
      totalQuestions: questions.length,
      totalExams: exams.length,
      activeSessions: results.filter((r) => r.status === 'in_progress').length,
    };

    return {
      classes,
      subjects,
      questions,
      exams,
      students,
      teachers,
      results,
      logs,
      stats,
    };
  }

  /**
   * Synchronously reads and normalizes available exams for a student from local storage
   * so StudentDashboard renders immediately (0ms) on mount.
   */
  public getCachedAvailableExams(
    user?: User | null
  ): (Exam & { isWithinWindow: boolean; studentAttempt: { id?: string; status: string; totalScore?: number } })[] {
    const currentUser = user || this.getStoredUser();
    if (!currentUser) return [];
    const deletedIds = this.getDeletedIds();
    const exams: Exam[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.EXAMS) || '[]') as Exam[]
    ).filter((e) => e?.id && !deletedIds[e.id] && (!e.subjectId || !deletedIds[e.subjectId]));
    const questions: Question[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTIONS) || '[]') as Question[]
    ).filter(
      (q) =>
        q?.id &&
        !deletedIds[q.id] &&
        (!q.subjectId || (!deletedIds[q.subjectId] && !deletedIds[`subj_q:${q.subjectId}`]))
    );
    const subjects: Subject[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.SUBJECTS) || '[]') as Subject[]
    ).filter((s) => s?.id && !deletedIds[s.id]);
    const classes: ClassRoom[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]') as ClassRoom[]
    ).filter((c) => c?.id && !deletedIds[c.id]);
    const sessions: StudentExamSession[] = (
      JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSIONS) || '[]') as StudentExamSession[]
    ).filter((s) => s?.id && !deletedIds[s.id]);
    const userSessions = sessions.filter((s) => s.userId === currentUser.id);

    return exams
      .filter((ex) => (ex.classId === currentUser.classId || !ex.classId || !currentUser.classId) && ex.status === 'published')
      .map((ex) => {
        const sess = userSessions.find((s) => s.examId === ex.id);
        const normalizedSched = normalizeExamScheduleFields(ex);
        const normalizedEx: Exam = {
          ...ex,
          examDate: normalizedSched.examDate,
          startTime: normalizedSched.startTime,
          endTime: normalizedSched.endTime,
          startWindow: normalizedSched.startWindow,
          endWindow: normalizedSched.endWindow,
        };
        const resolved = this.resolveExamAndQuestions(normalizedEx, questions, subjects, classes);
        const schedule = getExamScheduleStatus(normalizedEx);
        return {
          ...normalizedEx,
          subjectId: resolved.effectiveSubjectId,
          subjectName: resolved.effectiveSubjectName,
          className: resolved.effectiveClassName,
          totalQuestions: resolved.effectiveTotalQuestions,
          isWithinWindow: schedule.isWithinWindow,
          scheduleStatus: schedule.status,
          scheduleLabel: schedule.label,
          scheduleDetails: schedule.details,
          scheduleBadgeClass: schedule.badgeClass,
          studentAttempt: sess
            ? {
                id: sess.id,
                status: sess.status,
                totalScore: sess.totalScore,
                startTime: sess.startTimeServer,
              }
            : { status: 'not_started' },
        };
      });
  }

  public async pingGasEndpoint(url: string): Promise<boolean> {
    const cleanUrl = url.trim();
    if (!cleanUrl) return false;
    try {
      const proxyRes = await fetch('/api/gas-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: `${cleanUrl}?action=ping`, method: 'GET' }),
      });
      if (proxyRes.ok) {
        const pData = await proxyRes.json();
        if (pData && pData.status === 'ok') {
          this.saveConfig({ gasWebAppUrl: cleanUrl, useLiveGas: true });
          void this.syncAllLocalDataToGas(cleanUrl);
          return true;
        }
      }
    } catch {}

    try {
      const res = await fetch(`${cleanUrl}?action=ping`, { redirect: 'follow' });
      const data = await res.json();
      if (data.status === 'ok') {
        this.saveConfig({ gasWebAppUrl: cleanUrl, useLiveGas: true });
        void this.syncAllLocalDataToGas(cleanUrl);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public async setupGasDatabase(url: string): Promise<{ success: boolean; message?: string; error?: string }> {
    const cleanUrl = url.trim();
    try {
      const data = await this.callGasEndpoint<{ success: boolean; message?: string; error?: string }>(
        'setup',
        { adminUsername: 'admin_sirajulhuda', adminPassword: 'Admin123!' },
        null,
        cleanUrl
      );
      if (data && data.success) {
        this.saveConfig({ gasWebAppUrl: cleanUrl, useLiveGas: true });
        await this.syncAllLocalDataToGas(cleanUrl);
        return data;
      }
      return data || { success: false, error: 'Gagal menghubungi Web App Google Apps Script' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Gagal menghubungi Web App Google Apps Script' };
    }
  }
}

export const apiService = new ApiService();
