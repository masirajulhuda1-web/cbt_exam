import React, { useState, useEffect } from 'react';
import { User } from '../../types';
import { EmblemLogo } from './EmblemLogo';
import {
  Menu,
  LogOut,
  ShieldAlert,
  Clock,
  Sparkles,
} from 'lucide-react';
import { formatIndoDate } from '../../utils/dateUtils';

interface NavbarProps {
  user: User | null;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onLogout: () => void;
  isExamMode?: boolean;
  onToggleSidebar?: () => void;
}

const TAB_TITLES: Record<string, { title: string; subtitle: string }> = {
  home: { title: 'Daftar Ujian Siswa', subtitle: 'Pilih jadwal ujian aktif semester Anda' },
  history: { title: 'Riwayat Nilai Semester', subtitle: 'Arsip perolehan nilai dan hasil kelulusan KKM' },
  guide: { title: 'Tata Tertib Ujian CBT', subtitle: 'Pedoman integritas dan anti-kecurangan madrasah' },
  monitoring: { title: 'Monitor Realtime Sesi Ujian', subtitle: 'Pengawasan langsung status peserta, waktu, dan tab switch' },
  'bank-soal': { title: 'Manajemen Bank Soal', subtitle: 'Kombinasi Pilihan Ganda, Essay/Isian, dan Menjodohkan' },
  jadwal: { title: 'Pengelolaan Jadwal Ujian', subtitle: 'Atur tanggal buka-tutup dan rotasi token 15 menit' },
  rombel: { title: 'Rombel & Kelas Madrasah', subtitle: 'Struktur rombel kelas X, XI, dan XII' },
  siswa: { title: 'Data Siswa & Akun Login', subtitle: 'Kelola NISN, rombel, dan verifikasi akun peserta' },
  'kartu-login': { title: 'Cetak Kartu Login Siswa', subtitle: 'Cetak kartu resmi CBT per kelas dengan layout cetak rapi' },
  guru: { title: 'Manajemen Akun Guru', subtitle: 'Akses khusus guru pengampu mata pelajaran' },
  rekap: { title: 'Rekapitulasi Nilai Ujian', subtitle: 'Laporan perolehan nilai dan ekspor nilai' },
  logs: { title: 'Log Audit & Anti-Cheat', subtitle: 'Rekaman deteksi pelanggaran dan status server' },
  'gas-center': { title: 'Integrasi Google Apps Script', subtitle: 'Koneksi Spreadsheet backend dan sinkronisasi awan' },
};

export const Navbar: React.FC<NavbarProps> = ({
  user,
  activeTab,
  onLogout,
  isExamMode = false,
  onToggleSidebar,
}) => {
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Format Indonesian Live Time
  const timeStr = currentTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const dateStr = formatIndoDate(currentTime.toISOString().split('T')[0]);

  // If student is actively taking an exam, show minimalist secured header
  if (isExamMode) {
    return (
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 md:px-8 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <EmblemLogo size="sm" showText={false} />
            <div>
              <h1 className="text-sm md:text-base font-bold text-slate-900 tracking-tight leading-tight">
                Ruang Ujian Mandiri CBT
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                MA Sirajul Huda Marindi &middot; Mode Pengawasan Aktif
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pengawasan Otomatis</span>
            <span className="tabular-nums font-mono">AKTIF</span>
          </div>
        </div>
      </header>
    );
  }

  const currentTabMeta = TAB_TITLES[activeTab] || {
    title: 'CBT MA Sirajul Huda',
    subtitle: 'Sistem Ujian Berbasis Komputer & Madrasah Digital',
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 py-3 shrink-0">
      <div className="flex items-center justify-between gap-4">
        {/* Left: Mobile Hamburger Toggle & Page Title */}
        <div className="flex items-center gap-3 min-w-0">
          {user && onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden cursor-pointer"
              title="Buka Menu Sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <div className="lg:hidden shrink-0">
            <EmblemLogo size="sm" showText={false} />
          </div>

          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate leading-tight">
              {currentTabMeta.title}
            </h1>
            <p className="text-[11px] text-slate-500 truncate hidden sm:block">
              {currentTabMeta.subtitle}
            </p>
          </div>
        </div>

        {/* Right: Live Clock & Quick Actions */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Live Clock (WIB) */}
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <Clock className="w-3.5 h-3.5 text-emerald-700" />
            <span className="font-semibold text-slate-700">{dateStr}</span>
            <span className="font-mono font-bold text-slate-900 bg-white px-1.5 py-0.5 rounded border border-slate-200/80">
              {timeStr} WIB
            </span>
          </div>

          {/* User Profile Pill */}
          {user && (
            <div className="flex items-center gap-2.5 pl-2">
              <div className="hidden sm:flex flex-col text-right">
                <span className="text-xs font-bold text-slate-900 leading-tight truncate max-w-[140px]">
                  {user.fullName}
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 uppercase">
                  {user.role === 'guru' ? 'GURU MAPEL' : user.role === 'admin' ? 'ADMIN' : 'SISWA'}
                </span>
              </div>

              <div className="w-8 h-8 rounded-full bg-emerald-700 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
              </div>

              <button
                type="button"
                onClick={onLogout}
                title="Keluar dari akun"
                className="p-2 rounded-xl text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
