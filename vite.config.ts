import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, Plugin} from 'vite';

interface SharedDbState {
  config?: Record<string, any>;
  users?: any[];
  classes?: any[];
  subjects?: any[];
  questions?: any[];
  exams?: any[];
  sessions?: any[];
  logs?: any[];
  deletedIds?: Record<string, boolean>;
  updatedAt?: string;
}

function cbtSharedBackendPlugin(): Plugin {
  const dbFilePath = path.resolve(import.meta.dirname, '.cbt-shared-db.json');
  let cachedState: SharedDbState | null = null;

  const readState = (): SharedDbState => {
    if (cachedState) return cachedState;
    try {
      if (fs.existsSync(dbFilePath)) {
        const raw = fs.readFileSync(dbFilePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const nextCache: SharedDbState = parsed;
          cachedState = nextCache;
          return nextCache;
        }
      }
    } catch {
      // ignore read errors
    }
    return cachedState || {};
  };

  const writeState = (state: SharedDbState) => {
    cachedState = state;
    try {
      const tmpPath = `${dbFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
      fs.renameSync(tmpPath, dbFilePath);
    } catch {
      try {
        fs.writeFileSync(dbFilePath, JSON.stringify(state, null, 2), 'utf-8');
      } catch {
        // ignore write errors
      }
    }
  };

  const mergeById = (existing: any[] = [], incoming: any[] = [], deleted: Record<string, boolean> = {}, keyField = 'id') => {
    const map = new Map<string, any>();
    const isItemDeleted = (item: any) => {
      const k = String(item?.[keyField] || '');
      if (!k || deleted[k]) return true;
      if (item?.subjectId && deleted[String(item.subjectId)]) return true;
      if (item?.subjectId && deleted[`subj_q:${String(item.subjectId)}`] && item?.questionText !== undefined) return true;
      return false;
    };
    for (const item of existing) {
      if (!isItemDeleted(item)) {
        map.set(String(item[keyField]), item);
      }
    }
    for (const item of incoming) {
      if (!isItemDeleted(item)) {
        const k = String(item[keyField]);
        const prev = map.get(k);
        map.set(k, prev ? { ...prev, ...item } : item);
      }
    }
    return Array.from(map.values());
  };

  const resolveMergedRole = (u: any): 'admin' | 'guru' | 'siswa' => {
    const idStr = String(u?.id || '').trim().toUpperCase();
    const unameStr = String(u?.username || '').trim().toLowerCase();
    const classIdStr = String(u?.classId || '').trim();
    const rawRole = String(u?.role || '').trim().toLowerCase();

    if (
      idStr.startsWith('USR-ADMIN') ||
      unameStr === 'admin_sirajulhuda' ||
      rawRole === 'admin' ||
      rawRole === 'administrator' ||
      rawRole === 'proktor'
    ) {
      return 'admin';
    }
    if (
      idStr.startsWith('USR-SISWA') ||
      unameStr.startsWith('siswa_') ||
      classIdStr !== '' ||
      (/^\d{4,14}$/.test(unameStr) && !unameStr.startsWith('19') && !unameStr.startsWith('20'))
    ) {
      return 'siswa';
    }
    if (rawRole === 'guru' || rawRole === 'teacher' || rawRole === 'pengawas' || rawRole === 'staff') {
      return 'guru';
    }
    return 'siswa';
  };

  const mergeUsers = (existing: any[] = [], incoming: any[] = [], deleted: Record<string, boolean> = {}) => {
    const byId = new Map<string, any>();
    const usernameToId = new Map<string, string>();

    const normUser = (u: string) => String(u || '').trim().toLowerCase();
    const stripZero = (u: string) => {
      const t = normUser(u);
      return /^0+\d+$/.test(t) ? t.replace(/^0+/, '') : t;
    };
    const isDeletedUser = (u: any) => {
      if (!u || !u.id) return true;
      if (deleted[String(u.id)]) return true;
      const nu = normUser(u.username);
      const sz = stripZero(u.username);
      if (nu && (deleted[`uname:${nu}`] || deleted[`USR-SISWA-${nu}`] || deleted[`USR-GURU-${nu}`])) return true;
      if (sz && deleted[`uname:${sz}`]) return true;
      return false;
    };

    for (const u of existing) {
      if (isDeletedUser(u)) continue;
      const sanitized = { ...u, role: resolveMergedRole(u) };
      byId.set(String(sanitized.id), sanitized);
      if (sanitized.username) usernameToId.set(normUser(sanitized.username), String(sanitized.id));
    }

    for (const u of incoming) {
      if (isDeletedUser(u)) continue;
      const uKey = normUser(u.username);
      const existingIdByUsername = uKey ? usernameToId.get(uKey) : undefined;
      const targetId = existingIdByUsername || String(u.id);
      if (deleted[targetId]) continue;
      const prev = byId.get(targetId);
      const rawMerged = prev
        ? {
            ...prev,
            ...u,
            id: targetId,
            classId: u.classId || prev.classId || '',
            passwordHash: u.passwordHash || prev.passwordHash,
            salt: u.salt || prev.salt,
          }
        : { ...u, id: targetId };
      const finalRole = resolveMergedRole(rawMerged);
      const cleanId =
        finalRole === 'siswa' && String(rawMerged.id).toUpperCase().startsWith('USR-GURU')
          ? `USR-SISWA-${String(rawMerged.username || '').trim()}`
          : String(rawMerged.id);
      if (deleted[cleanId]) continue;
      const merged = { ...rawMerged, id: cleanId, role: finalRole };
      if (cleanId !== targetId) {
        byId.delete(targetId);
      }
      byId.set(cleanId, merged);
      if (uKey) usernameToId.set(uKey, cleanId);
    }

    return Array.from(byId.values());
  };

  const readJsonBody = (req: any): Promise<any> =>
    new Promise((resolve) => {
      let body = '';
      req.on('data', (chunk: any) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });

  const mergeSessions = (existing: any[] = [], incoming: any[] = [], deleted: Record<string, boolean> = {}) => {
    const map = new Map<string, any>();
    const isSessDeleted = (s: any) => {
      if (!s?.id) return true;
      // Active in-progress exams are never deleted/hidden
      if (s.status === 'in_progress') return false;
      if (deleted[String(s.id)]) return true;
      if (s.examId && deleted[String(s.examId)]) return true;
      return false;
    };
    for (const s of existing) {
      if (!isSessDeleted(s)) {
        map.set(String(s.id), s);
      }
    }
    for (const s of incoming) {
      if (isSessDeleted(s)) continue;
      const k = String(s.id);
      const prev = map.get(k);
      if (!prev) {
        map.set(k, s);
      } else {
        // Monotonic session merge: progress, answers, questionOrder, and violation strikes NEVER regress!
        const mergedAnswers = { ...(prev.answers || {}), ...(s.answers || {}) };
        const mergedDoubtful = { ...(prev.doubtful || {}), ...(s.doubtful || {}) };
        const mergedManualGrades = { ...(prev.manualGrades || {}), ...(s.manualGrades || {}) };
        const mergedQuestionOrder =
          Array.isArray(s.questionOrder) && s.questionOrder.length > 0
            ? s.questionOrder
            : Array.isArray(prev.questionOrder)
            ? prev.questionOrder
            : [];
        const mergedOptionOrderMap =
          s.optionOrderMap && Object.keys(s.optionOrderMap).length > 0
            ? s.optionOrderMap
            : (prev.optionOrderMap || {});
        const maxViolations = Math.max(Number(prev.violationCount) || 0, Number(s.violationCount) || 0);
        const isSubmitted = prev.status === 'submitted' || s.status === 'submitted';
        const isTimedOut = !isSubmitted && (prev.status === 'timed_out' || s.status === 'timed_out');
        const finalStatus = isSubmitted ? 'submitted' : isTimedOut ? 'timed_out' : (s.status || prev.status || 'in_progress');

        map.set(k, {
          ...prev,
          ...s,
          answers: mergedAnswers,
          doubtful: mergedDoubtful,
          questionOrder: mergedQuestionOrder,
          optionOrderMap: mergedOptionOrderMap,
          manualGrades: Object.keys(mergedManualGrades).length > 0 ? mergedManualGrades : undefined,
          violationCount: maxViolations,
          status: finalStatus,
          startTimeServer: prev.startTimeServer || s.startTimeServer || s.startTime,
          endTimeServer: s.endTimeServer || prev.endTimeServer || (isSubmitted ? new Date().toISOString() : ''),
          totalScore: isSubmitted ? (s.totalScore ?? prev.totalScore ?? 0) : (s.totalScore || prev.totalScore || 0),
          correctCount: isSubmitted ? (s.correctCount ?? prev.correctCount ?? 0) : (s.correctCount || prev.correctCount || 0),
          incorrectCount: isSubmitted ? (s.incorrectCount ?? prev.incorrectCount ?? 0) : (s.incorrectCount || prev.incorrectCount || 0),
          unansweredCount: isSubmitted ? (s.unansweredCount ?? prev.unansweredCount ?? 0) : (s.unansweredCount || prev.unansweredCount || 0),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return Array.from(map.values());
  };

  const mergeLogs = (existing: any[] = [], incoming: any[] = []) => {
    const map = new Map<string, any>();
    for (const l of existing) {
      if (l?.id) map.set(String(l.id), l);
    }
    for (const l of incoming) {
      if (l?.id) {
        map.set(String(l.id), l);
      } else if (l) {
        const genKey = `${l.timestamp || ''}_${l.userId || ''}_${l.action || ''}`;
        map.set(genKey, { ...l, id: genKey });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
      .slice(0, 250);
  };

  const attachMiddlewares = (middlewares: any) => {
    // Ultra-fast sub-millisecond realtime monitoring endpoint
    middlewares.use('/api/realtime-monitor', async (req: any, res: any, next: any) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      if (req.method === 'GET') {
        const current = readState();
        const deleted = current.deletedIds || {};
        const users = current.users || [];
        const userMap = new Map(users.map((u: any) => [String(u.id), u]));
        const subjects = (current.subjects || []).filter((s: any) => s?.id && !deleted[s.id]);
        const exams = (current.exams || []).filter(
          (e: any) => e?.id && !deleted[e.id] && (!e.subjectId || !deleted[e.subjectId])
        );
        const sessions = (current.sessions || []).filter((s: any) => s?.id && (s.status === 'in_progress' || !deleted[s.id]));
        const logs = (current.logs || []).slice(0, 150);

        const results = sessions.map((s: any) => {
          const u =
            userMap.get(String(s.userId)) ||
            users.find(
              (usr: any) =>
                String(usr.username).toLowerCase() === String(s.userId).toLowerCase() ||
                String(usr.id).toLowerCase() === String(s.userId).toLowerCase()
            );
          const studentName =
            s.studentName && s.studentName !== 'Siswa'
              ? s.studentName
              : (u?.fullName || s.studentName || 'Siswa');
          const username = s.username || u?.username || s.userId || '';
          const classId = s.className || u?.classId || '';
          const answeredCount =
            typeof s.answeredCount === 'number'
              ? s.answeredCount
              : Object.keys(s.answers || {}).length;

          return {
            id: s.id,
            examId: s.examId,
            userId: s.userId,
            studentName,
            username,
            classId,
            startTime: s.startTimeServer || s.startTime || new Date().toISOString(),
            endTime: s.endTimeServer || s.endTime,
            status: s.status || 'in_progress',
            totalScore: s.totalScore ?? 0,
            correctCount: s.correctCount ?? 0,
            incorrectCount: s.incorrectCount ?? 0,
            unansweredCount: s.unansweredCount ?? 0,
            violationCount: s.violationCount ?? 0,
            answeredCount,
          };
        });

        const activeSessions = results.filter((r: any) => r.status === 'in_progress').length;
        const stats = {
          totalStudents: users.filter((u: any) => resolveMergedRole(u) === 'siswa').length,
          totalQuestions: (current.questions || []).filter((q: any) => q?.id && !deleted[q.id]).length,
          totalExams: exams.length,
          activeSessions,
        };

        res.statusCode = 200;
        res.end(JSON.stringify({
          success: true,
          results,
          stats,
          subjects,
          exams,
          logs,
          serverTime: new Date().toISOString(),
        }));
        return;
      }
      next();
    });

    // Session answer review endpoint (fetches full submitted answers & question list for a session)
    middlewares.use('/api/session-review', async (req: any, res: any, next: any) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      try {
        const urlObj = new URL(req.url || '/', 'http://localhost');
        const sessionId = String(urlObj.searchParams.get('sessionId') || '').trim();
        if (!sessionId) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: 'sessionId wajib diisi.' }));
          return;
        }
        const current = readState();
        const session = (current.sessions || []).find((s: any) => String(s.id) === sessionId);
        if (!session) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: 'Sesi tidak ditemukan di server lokal.' }));
          return;
        }
        const exam = (current.exams || []).find((e: any) => String(e.id) === String(session.examId)) || null;
        const users = current.users || [];
        const user =
          users.find((u: any) => String(u.id) === String(session.userId)) ||
          users.find((u: any) => String(u.username).toLowerCase() === String(session.userId).toLowerCase()) ||
          null;
        const subjects = current.subjects || [];
        const allQuestions = current.questions || [];

        res.statusCode = 200;
        res.end(JSON.stringify({
          success: true,
          session,
          exam,
          user,
          subjects,
          questions: allQuestions,
        }));
      } catch (err: any) {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message || 'Gagal memuat review sesi.' }));
      }
    });

    // Lightweight atomic single-answer endpoint (<300B payload, zero full-DB transfer overhead)
    middlewares.use('/api/session-answer', async (req: any, res: any, next: any) => {
      if (req.method !== 'POST') {
        next();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      try {
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId || '').trim();
        const questionId = String(body.questionId || '').trim();
        if (!sessionId || !questionId) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: 'sessionId/questionId kosong' }));
          return;
        }
        const current = readState();
        const sessions = Array.isArray(current.sessions) ? [...current.sessions] : [];
        let idx = sessions.findIndex((s: any) => String(s?.id) === sessionId);
        if (idx === -1) {
          sessions.push({
            id: sessionId,
            examId: String(body.examId || ''),
            userId: String(body.userId || ''),
            studentName: String(body.studentName || 'Siswa'),
            className: String(body.className || ''),
            startTimeServer: new Date().toISOString(),
            status: 'in_progress',
            violationCount: 0,
            questionOrder: [questionId],
            optionOrderMap: {},
            answers: { [questionId]: String(body.selectedOption ?? '') },
            doubtful: { [questionId]: Boolean(body.isDoubtful) },
            updatedAt: new Date().toISOString(),
          });
        } else {
          const prev = sessions[idx];
          const nextAnswers = { ...(prev.answers || {}), [questionId]: String(body.selectedOption ?? '') };
          const nextDoubtful = { ...(prev.doubtful || {}), [questionId]: Boolean(body.isDoubtful) };
          const prevOrder = Array.isArray(prev.questionOrder) ? prev.questionOrder : [];
          const nextOrder = prevOrder.includes(questionId) ? prevOrder : [...prevOrder, questionId];
          sessions[idx] = {
            ...prev,
            examId: prev.examId || String(body.examId || ''),
            userId: prev.userId || String(body.userId || ''),
            studentName: (prev.studentName && prev.studentName !== 'Siswa') ? prev.studentName : (String(body.studentName || prev.studentName || 'Siswa')),
            className: prev.className || String(body.className || ''),
            answers: nextAnswers,
            doubtful: nextDoubtful,
            questionOrder: nextOrder,
            answeredCount: Object.keys(nextAnswers).filter((k) => String(nextAnswers[k] ?? '').trim() !== '').length,
            updatedAt: new Date().toISOString(),
          };
        }
        writeState({
          ...current,
          sessions,
          updatedAt: new Date().toISOString(),
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (err: any) {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message || 'Gagal menyimpan jawaban' }));
      }
    });

    // Lightweight atomic session upsert endpoint (used on startExam, submitExam, and essay grading)
    middlewares.use('/api/session-sync', async (req: any, res: any, next: any) => {
      if (req.method !== 'POST') {
        next();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      try {
        const body = await readJsonBody(req);
        const incoming = body?.session;
        if (!incoming?.id) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: 'session.id wajib diisi.' }));
          return;
        }
        const current = readState();
        const deletedIds: Record<string, boolean> = { ...(current.deletedIds || {}) };
        delete deletedIds[String(incoming.id)];
        const mergedSessions = mergeSessions(current.sessions || [], [incoming], deletedIds);
        writeState({
          ...current,
          sessions: mergedSessions,
          deletedIds,
          updatedAt: new Date().toISOString(),
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (err: any) {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message || 'Gagal menyinkronkan sesi.' }));
      }
    });

    middlewares.use('/api/shared-state', async (req: any, res: any, next: any) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      if (req.method === 'GET') {
        const state = readState();
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true, state }));
        return;
      }

      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const current = readState();
        const deletedIds: Record<string, boolean> = {
          ...(current.deletedIds || {}),
          ...(body.deletedIds || {}),
        };
        if (Array.isArray(body.unmarkDeletedIds)) {
          for (const k of body.unmarkDeletedIds) {
            delete deletedIds[String(k)];
          }
        }

        const currentConfig = current.config || {};
        const incomingConfig = body.config || {};
        const mergedConfig = {
          ...currentConfig,
          ...incomingConfig,
          // Preserve non-empty gasWebAppUrl across devices unless explicitly cleared
          gasWebAppUrl:
            body.clearGas === true
              ? ''
              : incomingConfig.gasWebAppUrl?.trim() || currentConfig.gasWebAppUrl?.trim() || '',
          useLiveGas:
            body.clearGas === true
              ? false
              : Boolean(
                  (incomingConfig.gasWebAppUrl?.trim() && incomingConfig.useLiveGas !== false) ||
                    (currentConfig.gasWebAppUrl?.trim() && currentConfig.useLiveGas)
                ),
        };

        const nextState: SharedDbState = {
          config: mergedConfig,
          users: mergeUsers(current.users, body.users, deletedIds),
          classes: mergeById(current.classes, body.classes, deletedIds, 'id'),
          subjects: mergeById(current.subjects, body.subjects, deletedIds, 'id'),
          questions: mergeById(current.questions, body.questions, deletedIds, 'id'),
          exams: mergeById(current.exams, body.exams, deletedIds, 'id'),
          sessions: mergeSessions(current.sessions, body.sessions, deletedIds),
          logs: mergeLogs(current.logs, body.logs),
          deletedIds,
          updatedAt: new Date().toISOString(),
        };

        writeState(nextState);
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true, state: nextState }));
        return;
      }

      next();
    });

    middlewares.use('/api/gas-proxy', async (req: any, res: any, next: any) => {
      if (req.method !== 'POST') {
        next();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      const body = await readJsonBody(req);
      const targetUrl = String(body.url || '').trim();
      const method = String(body.method || 'POST').toUpperCase();
      const payload = body.payload;

      if (!targetUrl || !targetUrl.startsWith('https://script.google.com/')) {
        res.statusCode = 400;
        res.end(JSON.stringify({ success: false, error: 'URL Google Apps Script tidak valid.' }));
        return;
      }

      try {
        const response = await fetch(targetUrl, {
          method,
          redirect: 'follow',
          headers:
            method === 'POST'
              ? { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' }
              : { Accept: 'application/json' },
          body: method === 'POST' ? JSON.stringify(payload || {}) : undefined,
        });
        const text = await response.text();
        try {
          const json = JSON.parse(text);
          res.statusCode = 200;
          res.end(JSON.stringify(json));
        } catch {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: 'Respons GAS bukan JSON yang valid.', raw: text.slice(0, 300) }));
        }
      } catch (err: any) {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message || 'Gagal menghubungi server Google Apps Script.' }));
      }
    });
  };

  return {
    name: 'cbt-shared-backend',
    configureServer(server) {
      attachMiddlewares(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddlewares(server.middlewares);
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [react(), tailwindcss(), cbtSharedBackendPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
    },
  };
});
