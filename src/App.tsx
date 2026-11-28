import React, { useState, useEffect } from 'react';
import { User } from './types';
import { apiService } from './services/apiService';
import { Navbar } from './components/common/Navbar';
import { Sidebar } from './components/common/Sidebar';
import { LoginView } from './components/auth/LoginView';
import { StudentDashboard } from './components/student/StudentDashboard';
import { ExamView } from './components/student/ExamView';
import { ExamResultView } from './components/student/ExamResultView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { CheckCircle2 } from 'lucide-react';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>('home');
  const [activeExam, setActiveExam] = useState<{ id: string; token: string } | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [lastExamResult, setLastExamResult] = useState<{
    sessionId?: string;
    score: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    submittedAt: string;
  } | null>(null);

  // Restore stored session if exists
  useEffect(() => {
    const user = apiService.getStoredUser();
    const token = apiService.getStoredToken();
    if (user && token) {
      setCurrentUser(user);
      if (user.role === 'admin' || user.role === 'guru') {
        setActiveTab('monitoring');
      } else {
        setActiveTab('home');
      }
    }
  }, []);

  const handleLoginSuccess = (user: User) => {
    setCurrentUser(user);
    setIsMobileSidebarOpen(false);
    if (user.role === 'siswa') {
      setActiveTab('home');
    } else {
      setActiveTab('monitoring');
    }
  };

  const handleLogout = () => {
    apiService.logout();
    setCurrentUser(null);
    setActiveExam(null);
    setLastExamResult(null);
    setIsMobileSidebarOpen(false);
    setActiveTab('home');
  };

  const handleStartExam = (examId: string, token: string) => {
    setActiveExam({ id: examId, token });
    setLastExamResult(null);
    setIsMobileSidebarOpen(false);
  };

  const handleFinishExam = (result: {
    sessionId?: string;
    score: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    submittedAt: string;
  }) => {
    setActiveExam(null);
    setLastExamResult(result);
  };

  const handleBackToDashboard = () => {
    setLastExamResult(null);
    setActiveTab('home');
  };

  // If user is not logged in
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Navbar
          user={null}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onLogout={handleLogout}
        />
        <main className="flex-1 flex items-center justify-center">
          <LoginView
            onLoginSuccess={handleLoginSuccess}
            onOpenGasGuide={() => {}}
          />
        </main>
      </div>
    );
  }

  // Active student exam room
  if (currentUser.role === 'siswa' && activeExam) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col">
        <Navbar
          user={currentUser}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onLogout={handleLogout}
          isExamMode={true}
        />
        <main className="flex-1 py-4">
          <ExamView
            user={currentUser}
            examId={activeExam.id}
            token={activeExam.token}
            onFinishExam={handleFinishExam}
            onExit={() => setActiveExam(null)}
          />
        </main>
      </div>
    );
  }

  // Post exam result view
  if (currentUser.role === 'siswa' && lastExamResult) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Navbar
          user={currentUser}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onLogout={handleLogout}
        />
        <main className="flex-1">
          <ExamResultView
            user={currentUser}
            result={lastExamResult}
            onBackToDashboard={handleBackToDashboard}
          />
        </main>
      </div>
    );
  }

  // Main Authenticated Workspace with Sidebar
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <Sidebar
        user={currentUser}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setIsMobileSidebarOpen(false);
        }}
        onLogout={handleLogout}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Navbar
          user={currentUser}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onLogout={handleLogout}
          onToggleSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
        />

        <main className="flex-1">
          {currentUser.role === 'siswa' ? (
            <>
              {activeTab === 'home' && (
                <StudentDashboard
                  user={currentUser}
                  onStartExam={handleStartExam}
                  onViewResult={() => {}}
                />
              )}
              {activeTab === 'history' && (
                <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-4">
                  <h2 className="text-xl font-bold text-slate-900">
                    Riwayat Nilai Semester
                  </h2>
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-2 shadow-xs">
                    <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                    <p className="text-base font-bold text-slate-900">
                      Nilai Ujian Anda Terhubung ke Buku Induk Madrasah
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      Seluruh lembar jawaban disimpan secara terenkripsi dan dapat dicetak oleh wali kelas saat pembagian raport semester.
                    </p>
                  </div>
                </div>
              )}
              {activeTab === 'guide' && (
                <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4 shadow-xs">
                    <h2 className="text-xl font-bold text-slate-900">
                      Tata Tertib Peserta CBT MA Sirajul Huda Marindi
                    </h2>
                    <ol className="list-decimal list-inside space-y-3 text-xs sm:text-sm text-slate-700 leading-relaxed">
                      <li>Peserta wajib menggunakan peramban (browser) standar seperti Chrome, Safari, atau Firefox.</li>
                      <li>Sebelum menekan tombol Mulai Ujian, pastikan baterai perangkat di atas 50% dan terhubung ke koneksi internet madrasah.</li>
                      <li>Sistem CBT dilengkapi dengan pendeteksi perpindahan aplikasi. Jika peserta beralih aplikasi atau membuka tab lain, alarm peringatan akan berbunyi secara otomatis dan pelanggaran dicatat oleh server pengawas.</li>
                      <li>Peserta dilarang menyalin (copy) teks butir soal atau kunci pilihan jawaban.</li>
                      <li>Jika terjadi kendala teknis (mati lampu, kuota habis, HP reboot), segera lapor ke proktor ruangan agar sesi Anda dapat di-reset melalui dashboard pengawas.</li>
                    </ol>
                  </div>
                </div>
              )}
            </>
          ) : (
            <AdminDashboard
              user={currentUser}
              activeTab={activeTab}
              onSelectTab={setActiveTab}
            />
          )}
        </main>

        {/* Clean, quiet footer */}
        <footer className="border-t border-slate-200 bg-white py-3.5 px-4 sm:px-6 text-center text-xs text-slate-500 shrink-0">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>&copy; 2026 MA Sirajul Huda Marindi &middot; Pengembang: <strong className="font-semibold text-slate-800">Siti Aisyah</strong></span>
            <span className="font-mono text-[11px] text-slate-400">
              CBT Engine v2.4 &middot; Google Apps Script & Sheets Backend
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
