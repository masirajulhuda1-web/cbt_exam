import React from 'react';
import { User } from '../../types';
import { EmblemLogo } from './EmblemLogo';
import {
  Activity,
  BookOpen,
  Calendar,
  GraduationCap,
  Users,
  CreditCard,
  KeyRound,
  Award,
  ShieldAlert,
  Database,
  LogOut,
  X,
  Sparkles,
  ChevronRight,
} from 'lucide-react';

interface SidebarProps {
  user: User;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onLogout: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ElementType;
  isLive?: boolean;
  badge?: string;
}

interface NavGroup {
  groupTitle: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  isOpenMobile,
  onCloseMobile,
}) => {
  const isGuru = user.role === 'guru';
  const isAdmin = user.role === 'admin';
  const isSiswa = user.role === 'siswa';

  // Navigation grouping based on role
  let navGroups: NavGroup[] = [];

  if (isSiswa) {
    navGroups = [
      {
        groupTitle: 'Menu Peserta Ujian',
        items: [
          { id: 'home', label: 'Daftar Ujian', icon: BookOpen },
          { id: 'history', label: 'Riwayat Nilai', icon: Award },
          { id: 'guide', label: 'Tata Tertib', icon: ShieldAlert },
        ],
      },
    ];
  } else if (isGuru) {
    navGroups = [
      {
        groupTitle: 'Pengawasan Ujian',
        items: [
          { id: 'monitoring', label: 'Monitoring Mapel', icon: Activity, isLive: true },
          { id: 'jadwal', label: 'Jadwal Ujian Mapel', icon: Calendar },
        ],
      },
      {
        groupTitle: 'Bank Soal & Penilaian',
        items: [
          { id: 'bank-soal', label: 'Bank Soal Mapel', icon: BookOpen },
          { id: 'rekap', label: 'Rekap Nilai Mapel', icon: Award },
        ],
      },
    ];
  } else {
    // Admin
    navGroups = [
      {
        groupTitle: 'Pusat Pengawasan',
        items: [
          { id: 'monitoring', label: 'Monitoring Realtime', icon: Activity, isLive: true },
          { id: 'jadwal', label: 'Jadwal Ujian', icon: Calendar },
        ],
      },
      {
        groupTitle: 'Bank Soal & Penilaian',
        items: [
          { id: 'bank-soal', label: 'Bank Soal', icon: BookOpen },
          { id: 'rekap', label: 'Rekap Nilai', icon: Award },
        ],
      },
      {
        groupTitle: 'Kesiswaan & Guru',
        items: [
          { id: 'rombel', label: 'Rombel Kelas', icon: GraduationCap },
          { id: 'siswa', label: 'Siswa & Kelas', icon: Users },
          { id: 'kartu-login', label: 'Cetak Kartu Login', icon: CreditCard },
          { id: 'guru', label: 'Akun Guru', icon: KeyRound },
        ],
      },
      {
        groupTitle: 'Sistem & Keamanan',
        items: [
          { id: 'logs', label: 'Log Anti-Cheat', icon: ShieldAlert },
          { id: 'gas-center', label: 'Google Apps Script', icon: Database },
        ],
      },
    ];
  }

  const handleItemClick = (id: string) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const roleLabel = isGuru ? 'GURU MAPEL' : isAdmin ? 'ADMIN CBT' : 'PESERTA SISWA';
  const roleBadgeColor = isGuru
    ? 'bg-blue-50 text-blue-800 border-blue-200'
    : isAdmin
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : 'bg-teal-50 text-teal-800 border-teal-200';

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpenMobile && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs lg:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-white shrink-0">
          <div className="cursor-pointer" onClick={() => handleItemClick(isSiswa ? 'home' : 'monitoring')}>
            <EmblemLogo size="sm" showText={true} />
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 lg:hidden"
            title="Tutup Menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Profile Card */}
        <div className="p-3.5 mx-3 my-2.5 bg-gradient-to-br from-slate-50 to-emerald-50/40 rounded-xl border border-slate-200/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-emerald-700 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
              {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-900 truncate leading-tight">
                {user.fullName}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded border uppercase tracking-wider ${roleBadgeColor}`}
                >
                  {roleLabel}
                </span>
                {user.className && (
                  <span className="text-[10px] text-slate-500 font-medium truncate">
                    &bull; {user.className}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Groups (Scrollable) */}
        <nav className="flex-1 px-3 py-2 space-y-4 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200">
          {navGroups.map((group, groupIdx) => (
            <div key={groupIdx} className="space-y-1">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
                {group.groupTitle}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleItemClick(item.id)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer group text-left ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-800 font-bold border border-emerald-200/80 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            isActive
                              ? 'text-emerald-700'
                              : 'text-slate-400 group-hover:text-slate-700'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.isLive && (
                          <span
                            className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"
                            title="Aktif Realtime"
                          />
                        )}
                        {item.badge && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-semibold">
                            {item.badge}
                          </span>
                        )}
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${
                            isActive
                              ? 'text-emerald-700 translate-x-0.5'
                              : 'text-slate-300 opacity-0 group-hover:opacity-100'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-100 bg-slate-50/70 shrink-0 space-y-2">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100/80 rounded-xl transition-colors border border-rose-200/60 cursor-pointer shadow-2xs"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Akun</span>
          </button>

          <div className="text-center pt-1 text-[10px] text-slate-400 font-medium">
            <span>CBT MA Sirajul Huda v2.4</span>
          </div>
        </div>
      </aside>
    </>
  );
};
