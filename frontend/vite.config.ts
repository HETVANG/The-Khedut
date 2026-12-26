import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const LOCAL_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(self), payment=(self)',
  'Content-Security-Policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' https://checkout.razorpay.com https://www.googletagmanager.com https://www.clarity.ms; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob: data: https://res.cloudinary.com; connect-src 'self' https://krishimitra-ai-8ni7.onrender.com http://localhost:5000 ws://localhost:* wss://localhost:* https://api.razorpay.com https://lumberjack.razorpay.com https://checkout.razorpay.com https://fcm.googleapis.com https://firebaseinstallations.googleapis.com https://www.google-analytics.com https://region1.google-analytics.com https://www.clarity.ms https://nominatim.openstreetmap.org; frame-src 'self' blob: https://krishimitra-ai-8ni7.onrender.com http://localhost:5000 https://api.razorpay.com https://checkout.razorpay.com; form-action 'self' https://api.razorpay.com; worker-src 'self' blob:"
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    headers: LOCAL_SECURITY_HEADERS
  },
  preview: {
    headers: LOCAL_SECURITY_HEADERS
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react/') || id.includes('react-dom/') || id.includes('react-router-dom/')) {
              return 'vendor-react';
            }
            if (id.includes('i18next') || id.includes('react-i18next')) {
              return 'vendor-i18n';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'vendor-charts';
            }
            if (id.includes('leaflet')) {
              return 'vendor-maps';
            }
            if (id.includes('@capacitor')) {
              return 'vendor-capacitor';
            }
            if (id.includes('axios') || id.includes('react-toastify')) {
              return 'vendor-utils';
            }
          }
        }
      }
    }
  }
});
