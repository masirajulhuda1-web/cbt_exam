import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { SessionReviewData, SessionReviewItem } from '../../types';
import { apiService } from '../../services/apiService';
import {
  X,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Flag,
  Printer,
  BookOpen,
  User as UserIcon,
  Clock,
  Award,
  AlertTriangle,
  RefreshCw,
  FileText,
} from 'lucide-react';

interface AnswerReviewModalProps {
  sessionId: string | null;
  viewerRole: 'admin' | 'guru' | 'siswa';
  onClose: () => void;
  onScoreUpdated?: () => void;
}

export const AnswerReviewModal: React.FC<AnswerReviewModalProps> = ({
  sessionId,
  viewerRole,
  onClose,
  onScoreUpdated,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<SessionReviewData | null>(null);
  const [filterStatus, setFilterStatus] = useState<'all' | 'correct' | 'incorrect' | 'answered' | 'unanswered' | 'doubtful'>('all');
  const [updatingQuestionId, setUpdatingQuestionId] = useState<string | null>(null);

  const isStaff = viewerRole === 'admin' || viewerRole === 'guru';

  useEffect(() => {
    if (!sessionId) {
      setReview(null);
      setError(null);
      return;
    }

    let isMounted = true;
    const fetchReview = async () => {
      setLoading(true);
      setError(null);
      setFilterStatus('all');
      try {
        const res = await apiService.getSessionReview(sessionId);
        if (!isMounted) return;
        if (res.success && res.review) {
          setReview(res.review);
        } else {
          setError(res.error || 'Gagal memuat detail review jawaban siswa.');
        }
      } catch {
        if (isMounted) setError('Terjadi kesalahan saat memuat review jawaban.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void fetchReview();
    return () => {
      isMounted = false;
    };
  }, [sessionId]);

  if (!sessionId || viewerRole !== 'guru') return null;

  // Penandaan benar/salah, poin, kunci jawaban, dan pembahasan hanya muncul untuk akun Guru & Admin
  const canSeeCorrectness = isStaff;
  const canSeeKeys = isStaff;

  const handleToggleEssayGrade = async (item: SessionReviewItem, isCorrect: boolean) => {
    if (!isStaff || !review || updatingQuestionId) return;
    setUpdatingQuestionId(item.questionId);
    try {
      const res = await apiService.updateEssayReviewGrade(review.sessionId, item.questionId, isCorrect);
      if (res.success && res.review) {
        setReview(res.review);
        if (onScoreUpdated) onScoreUpdated();
      }
    } finally {
      setUpdatingQuestionId(null);
    }
  };

  const handlePrintReview = () => {
    if (!review) return;
    const origTitle = document.title;
    const safeName = (review.studentName || 'Siswa').replace(/\s+/g, '_');
    const safeExam = (review.examTitle || 'Ujian').replace(/\s+/g, '_');
    document.title = `Review_Jawaban_${safeName}_${safeExam}`;
    document.body.classList.add('printing-review-modal');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-review-modal');
      document.title = origTitle;
    }, 800);
  };

  const items = review?.items || [];
  const answeredCount = items.filter((it) => it.status !== 'unanswered').length;
  const doubtfulCount = items.filter((it) => it.isDoubtful).length;
  const filteredItems = items.filter((it) => {
    if (canSeeCorrectness && filterStatus === 'correct') return it.status === 'correct';
    if (canSeeCorrectness && filterStatus === 'incorrect') return it.status === 'incorrect';
    if (filterStatus === 'answered') return it.status !== 'unanswered';
    if (filterStatus === 'unanswered') return it.status === 'unanswered';
    if (filterStatus === 'doubtful') return it.isDoubtful;
    return true;
  });

  const isPassed = (review?.totalScore ?? 0) >= (review?.passingScore ?? 75);

  return createPortal(
    <div className="review-modal-root fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden print:max-w-none print:max-h-none print:shadow-none print:border-0 print:rounded-none">
        {/* Sticky Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0 print:bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base truncate">
                Review Lembar Jawaban Siswa
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {review ? `${review.examTitle} · ${review.subjectName}` : 'Memuat rincian jawaban...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 no-print">
            {review && (
              <button
                type="button"
                onClick={handlePrintReview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cetak / PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
              aria-label="Tutup Review"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 print:overflow-visible print:p-2">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                Memuat seluruh butir soal dan jawaban yang dikirim...
              </p>
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
              <p className="text-sm font-bold text-rose-800">Tidak Dapat Memuat Review Jawaban</p>
              <p className="text-xs text-rose-700">{error}</p>
            </div>
          ) : review ? (
            <>
              {/* Student & Score Summary Card */}
              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                <div className="md:col-span-2 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                      <UserIcon className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{review.studentName}</span>
                    </span>
                    {review.username && (
                      <span className="text-[11px] font-mono font-semibold text-slate-600 bg-white px-2 py-1 rounded-lg border border-slate-200">
                        NISN: {review.username}
                      </span>
                    )}
                    {review.className && review.className !== '-' && (
                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200">
                        {review.className}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      <strong>{review.subjectName}</strong>
                    </span>
                    {review.endTime && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Dikumpulkan: {new Date(review.endTime).toLocaleString('id-ID')}
                      </span>
                    )}
                    {review.violationCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                        {review.violationCount}x Pelanggaran Tab
                      </span>
                    )}
                  </div>

                  {/* Counters */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    {canSeeCorrectness ? (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Benar: <strong className="font-mono">{review.correctCount}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                          <XCircle className="w-3.5 h-3.5 text-rose-600" />
                          Salah: <strong className="font-mono">{review.incorrectCount}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                          <MinusCircle className="w-3.5 h-3.5 text-slate-500" />
                          Kosong: <strong className="font-mono">{review.unansweredCount}</strong>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                          Terjawab: <strong className="font-mono">{answeredCount}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                          <MinusCircle className="w-3.5 h-3.5 text-slate-500" />
                          Kosong: <strong className="font-mono">{review.unansweredCount}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Final Score Box */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 text-center flex flex-col items-center justify-center">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Nilai Akhir
                  </span>
                  <div className="text-4xl font-black font-mono text-slate-900 tabular-nums my-0.5">
                    {review.totalScore}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                      isPassed
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <Award className="w-3 h-3" />
                    <span>{isPassed ? `TUNTAS (KKM ${review.passingScore})` : `REMIDI (KKM ${review.passingScore})`}</span>
                  </span>
                </div>
              </div>

              {review.answersMissingReason && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 leading-relaxed">
                    <p className="font-bold">
                      Rincian Pilihan Jawaban per Butir Soal Belum Tersedia untuk Sesi Ini
                    </p>
                    <p>
                      {review.answersMissingReason === 'gas_outdated'
                        ? 'Ringkasan nilai dan jumlah Benar/Salah tetap tampil dari Google Spreadsheet, namun skrip Web App Google Apps Script masih versi sebelum fitur Review Jawaban sehingga rincian jawaban dari sheet ANSWERS tidak dapat ditarik. Untuk melihat rincian sesi lama, perbarui & Deploy ulang Code.gs di Google Apps Script (melalui menu Google Apps Script pada akun Admin). Ujian yang baru dikerjakan sekarang akan tersimpan rinciannya secara otomatis.'
                        : 'Sesi ini belum memiliki rekaman rincian jawaban per soal pada penyimpanan lokal maupun Google Spreadsheet, sehingga rincian pilihan siswa belum dapat ditampilkan.'}
                    </p>
                  </div>
                </div>
              )}

              {!canSeeCorrectness && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    Berikut adalah rincian jawaban yang telah Anda kirimkan. Review status benar/salah dan kunci jawaban hanya tersedia pada akun Guru dan Admin.
                  </span>
                </div>
              )}

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 no-print">
                <button
                  type="button"
                  onClick={() => setFilterStatus('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    filterStatus === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Semua ({items.length})
                </button>
                {canSeeCorrectness ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('correct')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        filterStatus === 'correct'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                      }`}
                    >
                      Benar ({review.correctCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterStatus('incorrect')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        filterStatus === 'incorrect'
                          ? 'bg-rose-700 text-white border-rose-700'
                          : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                      }`}
                    >
                      Salah ({review.incorrectCount})
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFilterStatus('answered')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      filterStatus === 'answered'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                    }`}
                  >
                    Terjawab ({answeredCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterStatus('unanswered')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    filterStatus === 'unanswered'
                      ? 'bg-slate-700 text-white border-slate-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Kosong ({review.unansweredCount})
                </button>
                {doubtfulCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterStatus('doubtful')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      filterStatus === 'doubtful'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    Ragu-ragu ({doubtfulCount})
                  </button>
                )}
              </div>

              {/* Questions & Submitted Answers List */}
              {items.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                  Rincian butir soal untuk sesi ini tidak tersedia di bank soal saat ini.
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                  Tidak ada soal pada kategori filter ini.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredItems.map((item) => {
                    const statusBadge = canSeeCorrectness
                      ? item.status === 'correct'
                        ? {
                            label: 'Benar',
                            cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                            icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
                          }
                        : item.status === 'incorrect'
                        ? {
                            label: 'Salah',
                            cls: 'bg-rose-50 text-rose-800 border-rose-200',
                            icon: <XCircle className="w-3.5 h-3.5 text-rose-600" />,
                          }
                        : {
                            label: 'Tidak Dijawab',
                            cls: 'bg-slate-100 text-slate-600 border-slate-200',
                            icon: <MinusCircle className="w-3.5 h-3.5 text-slate-500" />,
                          }
                      : item.status !== 'unanswered'
                      ? {
                          label: 'Terjawab',
                          cls: 'bg-blue-50 text-blue-800 border-blue-200',
                          icon: <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />,
                        }
                      : {
                          label: 'Tidak Dijawab',
                          cls: 'bg-slate-100 text-slate-600 border-slate-200',
                          icon: <MinusCircle className="w-3.5 h-3.5 text-slate-500" />,
                        };

                    const typeLabel =
                      item.questionType === 'essay'
                        ? 'Essay / Uraian'
                        : item.questionType === 'matching'
                        ? 'Menjodohkan'
                        : 'Pilihan Ganda';

                    return (
                      <div
                        key={item.questionId}
                        className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3 page-break-avoid"
                      >
                        {/* Item Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
                              No. {item.number}
                            </span>
                            <span className="text-[11px] font-semibold text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                              {typeLabel}
                            </span>
                            {item.isDoubtful && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                <Flag className="w-3 h-3 text-amber-600" />
                                <span>Ditandai Ragu</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {canSeeCorrectness && (
                              <span className="text-[11px] font-mono text-slate-500">
                                Poin: <strong className="text-slate-800">{item.earnedPoints}</strong>/{item.points}
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${statusBadge.cls}`}
                            >
                              {statusBadge.icon}
                              <span>{statusBadge.label}</span>
                            </span>
                          </div>
                        </div>

                        {/* Question Body */}
                        <div className="text-xs sm:text-sm text-slate-900 font-medium whitespace-pre-wrap leading-relaxed">
                          {item.questionText}
                        </div>

                        {/* Answer Breakdown by Type */}
                        {item.questionType === 'mcq' && item.options && (
                          <div className="space-y-1.5 pt-1">
                            {item.options.map((opt) => {
                              const isStudentChoice = item.studentAnswer === opt.key;
                              const isCorrectOption = canSeeKeys && item.correctAnswerKey === opt.key;
                              const cleanText = opt.text
                                .replace(new RegExp(`^[\\(\\[]?${opt.key}[\\.\\)\\]\\-]\\s+`, 'i'), '')
                                .trim();

                              let rowStyle = 'bg-white border-slate-200 text-slate-700';
                              if (canSeeCorrectness) {
                                if (isStudentChoice && isCorrectOption) {
                                  rowStyle = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                                } else if (isStudentChoice && !isCorrectOption) {
                                  rowStyle = 'bg-rose-50 border-rose-300 text-rose-900 font-semibold';
                                } else if (isCorrectOption) {
                                  rowStyle = 'bg-emerald-50/60 border-emerald-300 text-emerald-900';
                                }
                              } else if (isStudentChoice) {
                                rowStyle = 'bg-blue-50 border-blue-300 text-blue-950 font-semibold';
                              }

                              return (
                                <div
                                  key={opt.key}
                                  className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${rowStyle}`}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <span className="font-mono font-bold shrink-0">{opt.key}.</span>
                                    <span>{cleanText || opt.text}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {isStudentChoice && (
                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                          canSeeCorrectness
                                            ? item.status === 'correct'
                                              ? 'bg-emerald-700 text-white'
                                              : 'bg-rose-700 text-white'
                                            : 'bg-blue-700 text-white'
                                        }`}
                                      >
                                        {isStaff ? 'Jawaban Siswa' : 'Jawaban Anda'}
                                      </span>
                                    )}
                                    {isCorrectOption && !isStudentChoice && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        Kunci Jawaban
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {item.questionType === 'essay' && (
                          <div className="space-y-2 pt-1">
                            <div
                              className={`p-3 rounded-xl border text-xs space-y-1 ${
                                item.status === 'unanswered'
                                  ? 'bg-slate-50 border-slate-200 text-slate-500'
                                  : canSeeCorrectness
                                  ? item.status === 'correct'
                                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                                    : 'bg-rose-50/60 border-rose-200 text-rose-950'
                                  : 'bg-blue-50/50 border-blue-200 text-slate-900'
                              }`}
                            >
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                {isStaff ? 'Jawaban Dikirim Siswa:' : 'Jawaban yang Anda Kirim:'}
                              </span>
                              <p className="whitespace-pre-wrap font-medium">
                                {item.studentAnswer || '(Tidak ada jawaban yang dikirim)'}
                              </p>
                            </div>

                            {canSeeKeys && (
                              <div className="p-3 rounded-xl bg-emerald-50/40 border border-emerald-200/80 text-xs space-y-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                                  Kunci / Pedoman Jawaban:
                                </span>
                                <p className="whitespace-pre-wrap text-slate-800">{item.correctAnswerDisplay}</p>
                              </div>
                            )}

                            {isStaff && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 no-print">
                                <span className="text-[11px] text-slate-500">
                                  Koreksi Manual Guru (Essay):
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={updatingQuestionId === item.questionId}
                                    onClick={() => handleToggleEssayGrade(item, true)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                                      item.status === 'correct'
                                        ? 'bg-emerald-700 text-white border-emerald-700'
                                        : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Tandai Benar</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={updatingQuestionId === item.questionId}
                                    onClick={() => handleToggleEssayGrade(item, false)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                                      item.status === 'incorrect'
                                        ? 'bg-rose-700 text-white border-rose-700'
                                        : 'bg-white text-rose-700 border-rose-300 hover:bg-rose-50'
                                    }`}
                                  >
                                    <XCircle className="w-3 h-3" />
                                    <span>Tandai Salah</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {item.questionType === 'matching' && (
                          <div className="space-y-2 pt-1 text-xs">
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                Pasangan Jawaban Siswa:
                              </span>
                              <p className="font-medium text-slate-800">
                                {item.studentAnswer || '(Belum memilih pasangan)'}
                              </p>
                            </div>
                            {canSeeKeys && (
                              <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                                  Pasangan Kunci Jawaban:
                                </span>
                                <p className="font-medium text-emerald-950">{item.correctAnswerDisplay}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Explanation if present */}
                        {canSeeKeys && item.explanation && (
                          <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-100 text-xs text-slate-700 space-y-0.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
                              Pembahasan:
                            </span>
                            <p className="whitespace-pre-wrap">{item.explanation}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
          >
            Tutup Review
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
