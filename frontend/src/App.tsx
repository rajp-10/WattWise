import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/hooks/useAuth';
import { WorkflowProvider } from '@/context/WorkflowContext';
import { router } from '@/app/routes';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WorkflowProvider>
          <RouterProvider router={router} />
        </WorkflowProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

