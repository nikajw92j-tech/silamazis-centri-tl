import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { errorMessage } from '../lib/format';
import { PageLoader, Spinner } from '../components/ui/Spinner';

export default function AdminLogin() {
  const { session, isAdmin, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <PageLoader />;
  if (session && isAdmin) return <Navigate to="/admin" replace />;

  const from = (location.state as { from?: string } | null)?.from ?? '/admin';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) return setError('შეიყვანეთ ელ. ფოსტა და პაროლი.');
    setBusy(true);
    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-ivory lg:grid-cols-2">
      <div className="grain relative hidden overflow-hidden bg-ink lg:block">
        <img src="/images/hero-updo.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" />
        <div className="absolute bottom-12 left-12 right-12 text-ivory">
          <span className="font-display text-6xl italic">T&amp;L</span>
          <p className="mt-4 max-w-sm font-serif text-xl font-light leading-relaxed text-ivory/80">მართვის პანელი — მომსახურებები, ფასები, გალერეა და ჯავშნები ერთ სივრცეში.</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="w-full max-w-sm">
          <span className="font-display text-4xl italic lg:hidden">T&amp;L</span>
          <span className="mt-6 flex h-11 w-11 items-center justify-center rounded-full bg-ink text-ivory lg:mt-0">
            <Lock size={18} strokeWidth={1.5} />
          </span>
          <h1 className="mt-6 font-serif text-2xl">ადმინისტრატორის შესვლა</h1>
          <p className="mt-2 text-sm text-ink-400">შედით თქვენი ანგარიშით.</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="a-label">ელ. ფოსტა</label>
              <input id="email" type="email" className="a-input" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </div>
            <div>
              <label htmlFor="password" className="a-label">პაროლი</label>
              <div className="relative">
                <input id="password" type={show ? 'text' : 'password'} className="a-input pr-11" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-1.5 top-1/2 -translate-y-1/2 a-icon-btn" aria-label={show ? 'პაროლის დამალვა' : 'პაროლის ჩვენება'}>
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            {error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">{error}</p>}
            <button type="submit" disabled={busy} className="a-btn-primary w-full !py-3">
              {busy ? <Spinner /> : 'შესვლა'}
            </button>
          </form>
          <a href="/" className="mt-8 block text-center text-xs text-ink-400 hover:text-ink">← ვებსაიტზე დაბრუნება</a>
        </motion.div>
      </div>
    </div>
  );
}
