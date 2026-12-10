import { Outlet } from 'react-router-dom';

export default function AuthLayout() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-olive-200 via-olive-100 to-olive-50 text-olive-900 transition-colors duration-200 dark:from-olive-950 dark:via-olive-900 dark:to-olive-800 dark:text-olive-50">
      <Outlet />
    </main>
  );
}
