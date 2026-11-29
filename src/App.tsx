import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { isSupabaseConfigured } from './lib/supabase';
import { SiteDataProvider } from './hooks/useSiteData';
import { AuthProvider } from './hooks/useAuth';
import HomePage from './components/site/HomePage';
import SetupNotice from './components/SetupNotice';
import { PageLoader } from './components/ui/Spinner';

// The admin panel is code-split so it never weighs down the public site.
const AdminLogin = lazy(() => import('./admin/AdminLogin'));
const AdminLayout = lazy(() => import('./admin/AdminLayout'));
const Dashboard = lazy(() => import('./admin/pages/Dashboard'));
const ServicesAdmin = lazy(() => import('./admin/pages/ServicesAdmin'));
const PricingAdmin = lazy(() => import('./admin/pages/PricingAdmin'));
const GalleryAdmin = lazy(() => import('./admin/pages/GalleryAdmin'));
const AppointmentsAdmin = lazy(() => import('./admin/pages/AppointmentsAdmin'));
const MessagesAdmin = lazy(() => import('./admin/pages/MessagesAdmin'));
const SettingsAdmin = lazy(() => import('./admin/pages/SettingsAdmin'));
const BranchesAdmin = lazy(() => import('./admin/pages/BranchesAdmin'));

export default function App() {
  if (!isSupabaseConfigured) return <SetupNotice />;

  return (
    <>
      <Toaster
        position="top-center"
        richColors
        closeButton
        toastOptions={{ style: { fontFamily: '"Noto Sans Georgian", system-ui, sans-serif' } }}
      />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route
            path="/"
            element={
              <SiteDataProvider>
                <HomePage />
              </SiteDataProvider>
            }
          />
          <Route
            path="/admin/*"
            element={
              <AuthProvider>
                <Suspense fallback={<PageLoader />}>
                  <Routes>
                    <Route path="login" element={<AdminLogin />} />
                    <Route element={<AdminLayout />}>
                      <Route index element={<Dashboard />} />
                      <Route path="services" element={<ServicesAdmin />} />
                      <Route path="pricing" element={<PricingAdmin />} />
                      <Route path="branches" element={<BranchesAdmin />} />
                      <Route path="gallery" element={<GalleryAdmin />} />
                      <Route path="appointments" element={<AppointmentsAdmin />} />
                      <Route path="messages" element={<MessagesAdmin />} />
                      <Route path="settings" element={<SettingsAdmin />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/admin" replace />} />
                  </Routes>
                </Suspense>
              </AuthProvider>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
