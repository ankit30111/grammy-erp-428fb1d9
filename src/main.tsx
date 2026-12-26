
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/contexts/AuthContext'
import { PlantProvider } from '@/contexts/PlantContext'
import { DashboardScopeProvider } from '@/contexts/DashboardScopeContext'
import App from './App.tsx'
import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import { startPhoneApp } from '@/lib/phoneApp'

// Create a QueryClient instance
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 10, // 10 minutes (replaces cacheTime)
    },
  },
})

startPhoneApp()

const container = document.getElementById("root");
if (!container) throw new Error("Root element not found");

const root = createRoot(container);
root.render(
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <PlantProvider>
        <DashboardScopeProvider>
          <App />
        </DashboardScopeProvider>
      </PlantProvider>
    </AuthProvider>
  </QueryClientProvider>
);
