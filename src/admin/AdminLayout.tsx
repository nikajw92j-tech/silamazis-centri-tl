import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, ExternalLink, Images, LayoutDashboard, LogOut, Mail, Menu, Scissors, Settings, Store, Tags, X } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabase';
import { PageLoader } from '../components/ui/Spinner';

const NAV = [
  { to: '/admin', label: 'მთავარი', icon: LayoutDashboard, end: true },
  { to: '/admin/services', label: 'მომსახურებები', icon: Scissors },
  { to: '/admin/pricing', label: 'ფასების მართვა', icon: Tags },
  { to: '/admin/branches', label: 'ფილიალები', icon: Store },
  { to: '/admin/gallery', label: 'გალერეა', icon: Images },
  { to: '/admin/appointments', label: 'ჯავშნები', icon: CalendarDays, badge: 'appointments' as const },
  { to: '/admin/messages', label: 'შეტყობინებები', icon: Mail, badge: 'messages' as const },
  { to: '/admin/settings', label: 'ვებსაიტის პარამეტრები', icon: Settings },
];

export default function AdminLayout() {
  const { session, isAdmin, loading, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [badges, setBadges] = useState({ appointments: 0, messages: 0 });

  useEffect(() => setOpen(false), [location.pathname]);

  // Live counters for new appointment requests / unread messages.
  useEffect(() => {
    if (!isAdmin) return;
    const load = async () => {
      const [a, m] = await Promise.all([
        supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'new'),
        supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('is_read', false),
      ]);
      setBadges({ appointments: a.count ?? 0, messages: m.count ?? 0 });
    };
    load();
    const t = window.setInterval(load, 60000);
    window.addEventListener('admin:refresh-badges', load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('admin:refresh-badges', load);
    };
  }, [isAdmin, location.pathname]);

  if (loading) return <PageLoader />;
  if (!session || !isAdmin) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;

  const logout = async () => {
    await signOut();
    navigate('/admin/login', { replace: true });
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-6 pb-8 pt-7">
        <span className="font-display text-3xl italic text-ivory">T&amp;L</span>
        <span className="text-[11px] leading-tight text-ivory/50">
          მართვის
          <br />
          პანელი
        </span>
      </div>
      <nav className="flex-1 space-y-1 px-3" aria-label="ადმინისტრატორის მენიუ">
        {NAV.map(({ to, label, icon: Icon, end, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              clsx(
                'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] transition',
                isActive ? 'bg-ivory text-ink' : 'text-ivory/65 hover:bg-ivory/[0.06] hover:text-ivory',
              )
            }
          >
            <Icon size={17} strokeWidth={1.6} />
            <span className="flex-1">{label}</span>
            {badge && badges[badge] > 0 && (
              <span className="min-w-[20px] rounded-full bg-gold px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">{badges[badge]}</span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1 border-t border-ivory/10 p-3">
        <a href="/" target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] text-ivory/65 transition hover:bg-ivory/[0.06] hover:text-ivory">
          <ExternalLink size={17} strokeWidth={1.6} /> ვებსაიტის ნახვა
        </a>
        <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] text-ivory/65 transition hover:bg-red-500/10 hover:text-red-300">
          <LogOut size={17} strokeWidth={1.6} /> გასვლა
        </button>
        <p className="truncate px-3.5 pt-2 text-[11px] text-ivory/35" title={session.user.email}>{session.user.email}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F3EE]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 bg-ink lg:block">{sidebar}</aside>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 w-72 bg-ink lg:hidden"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            >
              <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-6 flex h-9 w-9 items-center justify-center rounded-lg text-ivory/60" aria-label="მენიუს დახურვა">
                <X size={18} />
              </button>
              {sidebar}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-ink/[0.06] bg-[#F6F3EE]/90 px-4 py-3 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setOpen(true)} className="a-icon-btn" aria-label="მენიუს გახსნა">
            <Menu size={20} />
          </button>
          <span className="font-display text-2xl italic">T&amp;L</span>
        </header>
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
