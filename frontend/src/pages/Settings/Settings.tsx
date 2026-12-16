import { useState, useCallback } from 'react';
import {
  User,
  Building2,
  Users,
  Palette,
  Shield,
  Info,
  Loader2,
  AlertTriangle,
  Plus,
  Save,
  Edit2,
  X,
  LogOut,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import {
  useOrganizations,
  useOrganizationMembers,
  useCreateOrganization,
  useAddOrganizationMember,
} from '@/hooks/useApi';
import type { Organization, OrganizationMember, OrganizationRole } from '@/types';
import './Settings.css';

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { data: orgsRes, isLoading: orgsLoading, isError: orgsError } = useOrganizations();
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const { data: membersRes, isLoading: membersLoading, isError: membersError } = useOrganizationMembers(activeOrgId || undefined);
  const createOrgMutation = useCreateOrganization();
  const addMemberMutation = useAddOrganizationMember();

  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<OrganizationRole>('VIEWER');
  type SettingsTabId = 'profile' | 'security' | 'organization' | 'users' | 'appearance' | 'about';
  const [activeTab, setActiveTab] = useState<SettingsTabId>('profile');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState(user?.name || '');
  const [editEmail, setEditEmail] = useState(user?.email || '');

  const organizations: Organization[] = orgsRes?.data || [];
  const members: OrganizationMember[] = membersRes?.data || [];

  const orgsBackendUnavailable = orgsRes?.isUnavailable === true;
  const membersBackendUnavailable = membersRes?.isUnavailable === true;

  const firstOrg = organizations[0];
  if (firstOrg && !activeOrgId) {
    setActiveOrgId(firstOrg.orgId);
  }

  const handleCreateOrg = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    await createOrgMutation.mutateAsync(newOrgName.trim());
    setNewOrgName('');
    setShowCreateOrg(false);
  }, [createOrgMutation, newOrgName]);

  const handleAddMember = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId || !newMemberEmail.trim()) return;
    await addMemberMutation.mutateAsync({
      orgId: activeOrgId,
      email: newMemberEmail.trim(),
      role: newMemberRole,
    });
    setNewMemberEmail('');
    setShowAddMember(false);
  }, [addMemberMutation, activeOrgId, newMemberEmail, newMemberRole]);

  const handleLogout = useCallback(() => {
    logout();
  }, [logout]);

  const tabs: ReadonlyArray<{ id: SettingsTabId; label: string; icon: typeof User }> = [
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'security', label: 'Security & Session', icon: Shield },
    { id: 'organization', label: 'Organization', icon: Building2 },
    { id: 'users', label: 'Users & Roles', icon: Users },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'about', label: 'About WattWise', icon: Info },
  ];

  const renderTabContent = () => {
    switch (activeTab) {
      case 'profile':
        return renderProfileTab();
      case 'organization':
        return renderOrganizationTab();
      case 'users':
        return renderUsersTab();
      case 'appearance':
        return renderAppearanceTab();
      case 'security':
        return renderSecurityTab();
      case 'about':
        return renderAboutTab();
      default:
        return null;
    }
  };

  const renderProfileTab = () => (
    <div className="settings-section">
      <h3 className="settings-section__title">My Profile</h3>
      <p className="settings-section__description">
        Your account information from the authentication system. Editing is disabled until backend APIs are available.
      </p>
      <div className="settings-card">
        <div className="settings-form">
          <div className="form-group">
            <label htmlFor="profile-name" className="form-label">Full Name</label>
            <input
              type="text"
              id="profile-name"
              className="form-input"
              value={isEditingProfile ? editName : (user?.name || '')}
              onChange={(e) => setEditName(e.target.value)}
              disabled={!isEditingProfile}
              placeholder="Full name"
            />
          </div>
          <div className="form-group">
            <label htmlFor="profile-email" className="form-label">Email Address</label>
            <input
              type="email"
              id="profile-email"
              className="form-input"
              value={isEditingProfile ? editEmail : (user?.email || '')}
              onChange={(e) => setEditEmail(e.target.value)}
              disabled={!isEditingProfile}
              placeholder="email@example.com"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Account Status</label>
            <div className="form-static">
              <span className="status-badge status-badge--active">Active</span>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Role</label>
            <div className="form-static">
              <span className="role-badge role-badge--admin">Administrator</span>
            </div>
          </div>
          {isEditingProfile && (
            <div className="form-actions">
              <button type="button" className="btn btn--secondary">
                <X size={16} /> Cancel
              </button>
              <button type="button" className="btn btn--primary" disabled={createOrgMutation.isPending}>
                <Save size={16} /> Save Changes
              </button>
            </div>
          )}
 {!isEditingProfile && (
            <div className="form-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setIsEditingProfile(true)}
                title="Editing is not available until backend APIs are implemented"
              >
                <Edit2 size={16} /> Edit Profile
              </button>
            </div>
          )}
          <div className="form-notice">
            <AlertTriangle size={14} />
            <span>
              Profile editing requires backend API implementation. Changes made here will not persist.
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  const renderOrganizationTab = () => (
    <div className="settings-section">
      <div className="settings-section__header">
        <div>
          <h3 className="settings-section__title">Organization Management</h3>
          <p className="settings-section__description">
            Manage your organization details and switch between organizations.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => setShowCreateOrg(true)}
          disabled={createOrgMutation.isPending}
        >
          <Plus size={16} /> Create Organization
        </button>
      </div>
 {showCreateOrg && (
        <div className="settings-card settings-card--modal">
          <h4 className="settings-card__title">Create New Organization</h4>
          <form onSubmit={handleCreateOrg} className="settings-form">
            <div className="form-group">
              <label htmlFor="org-name" className="form-label">Organization Name</label>
              <input
                type="text"
                id="org-name"
                className="form-input"
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="e.g., Demo Educational Institution"
                autoFocus
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setNewOrgName('');
                  setShowCreateOrg(false);
                }}
              >
                <X size={16} /> Cancel
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={createOrgMutation.isPending || !newOrgName.trim()}
              >
                {createOrgMutation.isPending ? (
                  <>
                    <Loader2 size={16} className="btn-spinner" /> Creating...
                  </>
                ) : (
                  <>
                    <Save size={16} /> Create Organization
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
 {orgsLoading && (
        <div className="settings-card settings-card--loading">
          <Loader2 size={32} className="login-loading__spinner" />
          <span>Loading organizations...</span>
        </div>
      )}
 {orgsError && (
        <div className="settings-card settings-card--error">
          <AlertTriangle size={24} />
          <span>Failed to load organizations: {String(orgsError)}</span>
        </div>
      )}
 {orgsBackendUnavailable && !orgsLoading && !orgsError && (
        <div className="settings-card settings-card--unavailable">
          <AlertTriangle size={24} className="unavailable-icon" />
          <h4>Backend Unavailable</h4>
          <p>Cannot connect to the organization API. Configure <code>VITE_API_BASE_URL</code> to connect to the backend.</p>
        </div>
      )}
 {!orgsLoading && !orgsError && !orgsBackendUnavailable && organizations.length === 0 && (
        <div className="settings-card settings-card--empty">
          <Building2 size={48} className="empty-icon" />
          <h4>No Organizations</h4>
          <p>You are not a member of any organizations. Create one to get started.</p>
        </div>
      )}
 {!orgsLoading && !orgsError && !orgsBackendUnavailable && organizations.length > 0 && (
        <div className="settings-card">
          <h4 className="settings-card__title">Your Organizations</h4>
          <div className="org-list">
            {organizations.map((org) => (
              <div
                key={org.orgId}
                className={`org-item ${activeOrgId === org.orgId ? 'org-item--active' : ''}`}
                onClick={() => setActiveOrgId(org.orgId)}
              >
                <div className="org-item__info">
                  <Building2 size={20} />
                  <div>
                    <div className="org-item__name">{org.orgName}</div>
                    <div className="org-item__id">{org.orgId}</div>
                  </div>
                </div>
                {activeOrgId === org.orgId && (
                  <span className="org-item__active-badge">Active</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderUsersTab = () => {
    if (!activeOrgId) {
      return (
        <div className="settings-section">
          <h3 className="settings-section__title">Users & Roles</h3>
          <p className="settings-section__description">
            Select an organization from the Organization tab to manage members.
          </p>
        </div>
      );
    }
    return (
      <div className="settings-section">
        <div className="settings-section__header">
          <div>
            <h3 className="settings-section__title">Users & Roles</h3>
            <p className="settings-section__description">
              Manage members for <strong>{organizations.find((o) => o.orgId === activeOrgId)?.orgName}</strong>. Roles: ADMIN, OPERATOR, ANALYST, VIEWER.
            </p>
          </div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setShowAddMember(true)}
            disabled={addMemberMutation.isPending}
          >
            <Plus size={16} /> Add Member
          </button>
        </div>
 {showAddMember && (
        <div className="settings-card settings-card--modal">
          <h4 className="settings-card__title">Add Organization Member</h4>
          <form onSubmit={handleAddMember} className="settings-form">
            <div className="form-group">
              <label htmlFor="member-email" className="form-label">Email Address</label>
              <input
                type="email"
                id="member-email"
                className="form-input"
                value={newMemberEmail}
                onChange={(e) => setNewMemberEmail(e.target.value)}
                placeholder="member@example.com"
                autoFocus
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="member-role" className="form-label">Role</label>
              <select
                id="member-role"
                className="form-input"
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value as OrganizationRole)}
              >
                <option value="VIEWER">VIEWER — Read-only access</option>
                <option value="ANALYST">ANALYST — View analytics and reports</option>
                <option value="OPERATOR">OPERATOR — Manage schedules and equipment</option>
                <option value="ADMIN">ADMIN — Full administrative access</option>
              </select>
            </div>
            <div className="form-notice form-notice--warning">
              <AlertTriangle size={14} />
              <span>
                The user must already have a registered account. Adding members requires ADMIN role.
              </span>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setNewMemberEmail('');
                  setShowAddMember(false);
                }}
              >
                <X size={16} /> Cancel
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={addMemberMutation.isPending || !newMemberEmail.trim()}
              >
                {addMemberMutation.isPending ? (
                  <>
                    <Loader2 size={16} className="btn-spinner" /> Adding...
                  </>
                ) : (
                  <>
                    <Save size={16} /> Add Member
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
 {membersLoading && (
        <div className="settings-card settings-card--loading">
          <Loader2 size={32} className="login-loading__spinner" />
          <span>Loading members...</span>
        </div>
      )}
 {membersError && (
        <div className="settings-card settings-card--error">
          <AlertTriangle size={24} />
          <span>Failed to load members: {String(membersError)}</span>
        </div>
      )}
 {membersBackendUnavailable && !membersLoading && !membersError && (
        <div className="settings-card settings-card--unavailable">
          <AlertTriangle size={24} className="unavailable-icon" />
          <h4>Backend Unavailable</h4>
          <p>Cannot connect to the organization members API.</p>
        </div>
      )}
 {!membersLoading && !membersError && !membersBackendUnavailable && members.length === 0 && (
        <div className="settings-card settings-card--empty">
          <Users size={48} className="empty-icon" />
          <h4>No Members</h4>
          <p>No members have been added to this organization yet.</p>
        </div>
      )}
 {!membersLoading && !membersError && !membersBackendUnavailable && members.length > 0 && (
        <div className="settings-card">
          <h4 className="settings-card__title">Organization Members</h4>
          <div className="table-responsive">
            <table className="members-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">User ID</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.userId}>
                    <td className="font-medium">{member.fullName}</td>
                    <td>{member.email}</td>
                    <td>
                      <span className={`role-badge role-badge--${member.role.toLowerCase()}`}>
                        {member.role}
                      </span>
                    </td>
                    <td className="font-mono text-xs">{member.userId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
  };

  const renderAppearanceTab = () => (
    <div className="settings-section">
      <h3 className="settings-section__title">Appearance & Preferences</h3>
      <p className="settings-section__description">
        Configure your interface preferences. Only functional controls are shown.
      </p>
      <div className="settings-card">
        <h4 className="settings-card__title">Theme</h4>
        <div className="settings-form">
          <div className="form-group">
            <label className="form-label">Color Scheme</label>
            <div className="form-static">
              <span className="theme-badge theme-badge--dark">Dark (Fixed)</span>
            </div>
            <p className="form-help">WattWise uses a dark charcoal theme with lime-green accents. Theme switching is not available.</p>
          </div>
 <div className="form-group">
            <label className="form-label">Sidebar</label>
            <div className="form-static">
              <span className="theme-badge">Collapsible</span>
            </div>
            <p className="form-help">The sidebar can be collapsed on desktop and toggled on mobile.</p>
          </div>
        </div>
      </div>
<div className="settings-card settings-card--notice">
        <Info size={20} className="notice-icon" />
        <div>
          <h5>Limited Customization</h5>
          <p>WattWise maintains a consistent design system across all pages. Additional appearance options may be added in future milestones.</p>
        </div>
      </div>
    </div>
  );

  const renderSecurityTab = () => (
    <div className="settings-section">
      <h3 className="settings-section__title">Security & Session</h3>
      <p className="settings-section__description">
        Account security and session management.
      </p>
      <div className="settings-card">
        <h4 className="settings-card__title">Account Information</h4>
        <div className="settings-form">
          <div className="form-group">
            <label className="form-label">Authentication Method</label>
            <div className="form-static">
              <span className="status-badge status-badge--active">JWT + HttpOnly Refresh Cookie</span>
            </div>
            <p className="form-help">Access tokens stored in memory only. Refresh tokens managed by browser as HttpOnly cookies.</p>
          </div>
 <div className="form-group">
            <label className="form-label">Token Expiry</label>
            <div className="form-static">
              <span className="theme-badge">900 seconds (15 minutes)</span>
            </div>
            <p className="form-help">Access tokens expire after 15 minutes. Automatic refresh via HttpOnly cookie.</p>
          </div>
          <div className="form-group">
            <label className="form-label">Session Status</label>
            <div className="form-static">
              <span className="status-badge status-badge--active">Active</span>
            </div>
            <p className="form-help">You are currently signed in.</p>
          </div>
        </div>
      </div>
<div className="settings-card">
        <h4 className="settings-card__title">Session Management</h4>
        <div className="settings-form">
          <div className="form-group">
            <label className="form-label">Sign Out</label>
            <div className="form-static">
              <button
                type="button"
                className="btn btn--danger"
                onClick={handleLogout}
              >
                <LogOut size={16} /> Sign Out
              </button>
              <p className="form-help">Ends your current session and clears the refresh cookie.</p>
            </div>
          </div>
        </div>
      </div>
<div className="settings-card settings-card--notice">
        <Shield size={20} className="notice-icon" />
        <div>
          <h5>Security Notes</h5>
          <ul className="security-notes">
            <li>Access tokens are never stored in localStorage or sessionStorage</li>
            <li>Refresh tokens are HttpOnly cookies managed by the browser</li>
            <li>All API requests require Authorization: Bearer &lt;token&gt;</li>
            <li>Concurrent refresh requests are deduplicated</li>
            <li>Infinite refresh loops are prevented</li>
          </ul>
        </div>
      </div>
    </div>
  );

  const renderAboutTab = () => (
    <div className="settings-section">
      <h3 className="settings-section__title">About WattWise</h3>
      <p className="settings-section__description">
        Platform information and data disclosures.
      </p>
      <div className="settings-card">
        <div className="about-header">
          <div className="about-logo">
            <div className="about-logo__icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            </div>
          </div>
          <div className="about-info">
            <h4 className="about-title">WattWise</h4>
            <p className="about-version">Integration-Ready Frontend</p>
          </div>
        </div>
        <p className="about-description">
          WattWise is an energy analytics platform for educational institutions. It provides dashboards, alerts,
          recommendations, schedules, verification, and reporting for monitoring and optimizing energy consumption
          across classrooms, labs, and other facilities.
        </p>
      </div>
 <div className="settings-card settings-card--disclosure">
        <AlertTriangle size={20} className="disclosure-icon" />
        <div>
          <h5 className="disclosure-title">Synthetic Dataset Disclosure</h5>
          <ul className="disclosure-list">
            <li>
              <strong>All energy readings, occupancy data, and analytics are synthetic.</strong>
              The platform uses a shared six-zone synthetic dataset (generation seed: 42) for development and demonstration.
            </li>
            <li>
              <strong>No live IoT monitoring.</strong> WattWise does not connect to actual CCTV cameras, PIR sensors,
              MQTT brokers, BACnet systems, Modbus devices, or any building management systems.
            </li>
            <li>
              <strong>Occupancy is synthetic headcount.</strong> Occupancy values represent simulated occupant counts,
              not motion detection or camera-based people counting.
            </li>
            <li>
              <strong>Equipment commands are simulated.</strong> Any equipment control actions are recorded through
              backend APIs but do not control real hardware.
            </li>
            <li>
              <strong>Savings are simulated.</strong> Recommendation approvals and savings verification are planned
              backend workflows. Verified savings require post-implementation data.
            </li>
          </ul>
        </div>
      </div>
      <div className="settings-card">
        <h4 className="settings-card__title">Technical Stack</h4>
        <div className="tech-stack">
          <div className="tech-item">
            <span className="tech-label">Frontend</span>
            <span className="tech-value">React 18, TypeScript, Vite, React Query, React Router</span>
          </div>
          <div className="tech-item">
            <span className="tech-label">Styling</span>
            <span className="tech-value">CSS Modules, CSS Custom Properties</span>
          </div>
          <div className="tech-item">
            <span className="tech-label">Icons</span>
            <span className="tech-value">Lucide React</span>
          </div>
          <div className="tech-item">
            <span className="tech-label">Backend (Target)</span>
            <span className="tech-value">Java 25, Spring Boot, PostgreSQL</span>
          </div>
          <div className="tech-item">
            <span className="tech-label">ML Service (Target)</span>
            <span className="tech-value">Python FastAPI</span>
          </div>
        </div>
      </div>
<div className="settings-card settings-card--notice">
        <Info size={20} className="notice-icon" />
        <div>
          <h5>Integration Status</h5>
          <p>This frontend is integration-ready. Backend APIs for organizations, audit logs, and most operational data
          endpoints are documented but not yet implemented. Configure <code>VITE_API_BASE_URL</code> to connect when available.</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="settings-page">
      <div className="settings-layout">
        <aside className="settings-sidebar" aria-label="Settings navigation">
          <nav className="settings-nav">
            <ul className="settings-nav__list" role="list">
              {tabs.map(({ id, label, icon: Icon }) => (
                <li key={id}>
                  <button
                    type="button"
                    className={`settings-nav__item ${activeTab === id ? 'settings-nav__item--active' : ''}`}
                    onClick={() => setActiveTab(id)}
                    aria-current={activeTab === id ? 'page' : undefined}
                  >
                    <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                    <span className="settings-nav__label">{label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <main className="settings-main" role="main">
          <header className="settings-header">
            <h2 className="settings-header__title">Settings</h2>
            <p className="settings-header__subtitle">Manage your account, organization, and preferences</p>
          </header>
          <div className="settings-content">
            {renderTabContent()}
          </div>
        </main>
      </div>
    </div>
  );
}
