import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { isSupabaseConfigured } from './lib/supabase';
import { SiteDataProvider } from './hooks/useSiteData';
import { LanguageProvider } from './i18n/lang';
import { AuthProvider } from './hooks/useAuth';
import SiteLayout from './components/site/SiteLayout';
import HomePage from './components/site/HomePage';
import ServicePage from './components/site/ServicePage';
import GalleryPage from './components/site/GalleryPage';
import ContactPage from './components/site/ContactPage';
import BookingPage from './components/site/BookingPage';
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
          {/* Public site: one data load shared by all pages. */}
          <Route
            element={
              <LanguageProvider>
                <SiteDataProvider>
                  <SiteLayout />
                </SiteDataProvider>
              </LanguageProvider>
            }
          >
            <Route path="/" element={<HomePage />} />
            <Route path="/services/:slug" element={<ServicePage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/booking" element={<BookingPage />} />
          </Route>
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
