import type { ReactNode } from 'react';
import { Zap } from 'lucide-react';
import { BuildingIllustration } from './BuildingIllustration';
import './AuthLayout.css';

interface AuthLayoutProps {
  children: ReactNode;
}

/**
 * Shared split-screen layout for the public authentication pages
 * (sign-in and registration). The left graphite panel carries the
 * WattWise branding and an architectural line illustration; the
 * right white panel hosts the form directly (no floating card).
 */
export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="auth-layout">
      <aside className="auth-layout__brand">
        <div className="auth-layout__brand-top">
          <span className="auth-layout__logo">
            <Zap size={20} strokeWidth={2.5} aria-hidden="true" />
          </span>
          <span className="auth-layout__wordmark">WattWise</span>
        </div>

        <div className="auth-layout__brand-mid">
          <BuildingIllustration />
          <p className="auth-layout__headline">
            Understand consumption. Optimize operations.
          </p>
          <p className="auth-layout__supporting">
            Monitor energy usage, identify inefficiencies and make informed
            operational decisions.
          </p>
        </div>
      </aside>

      <main className="auth-layout__panel">
        <div className="auth-layout__form-wrap">{children}</div>
      </main>
    </div>
  );
}
