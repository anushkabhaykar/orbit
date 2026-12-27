import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { KeyRound, Save, ShieldCheck } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext.jsx';
import { fetchAdminSettings, updateAdminSettings } from '../../services/apiClient.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

export default function AdminSettingsPage() {
  const { setAdminUser } = useWorkspace();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [adminName, setAdminName] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maxBriefsPerUser, setMaxBriefsPerUser] = useState(50);
  const [sessionTtlDays, setSessionTtlDays] = useState(7);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [savingConfig, setSavingConfig] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminSettings();
      setData(res);
      setAdminName(res.profile?.name || '');
      setMaintenanceMode(Boolean(res.settings?.maintenanceMode));
      setAllowRegistration(res.settings?.allowRegistration !== false);
      setMaintenanceMessage(res.settings?.maintenanceMessage || '');
      setMaxBriefsPerUser(Number(res.settings?.maxBriefsPerUser || 50));
      setSessionTtlDays(Number(res.settings?.sessionTtlDays || 7));
    } catch (err) {
      setError(err?.message || 'Failed to load admin settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await updateAdminSettings({
        adminName: adminName.trim(),
        maintenanceMode,
        allowRegistration,
        maintenanceMessage: maintenanceMessage.trim(),
        maxBriefsPerUser: Number(maxBriefsPerUser),
        sessionTtlDays: Number(sessionTtlDays),
      });
      if (res.user) setAdminUser(res.user);
      toast.success('Admin settings saved.');
      await load();
    } catch (err) {
      toast.error(err?.message || 'Could not save settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.warning('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await updateAdminSettings({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Administrator password updated.');
    } catch (err) {
      toast.error(err?.message || 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) return <SkeletonLoader variant="cards" count={3} />;
  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Unable to load settings"
        message={error}
        actionLabel="Retry"
        onAction={load}
      />
    );
  }

  return (
    <div className={styles.stack}>
      <p className={styles.subtitle}>
        Manage administrator profile, password, application controls, and inspect non-secret AI & security status.
      </p>

      <div className={styles.twoCol}>
        {/* Profile & Application Settings */}
        <form className={`${styles.card} ${styles.formGrid}`} onSubmit={handleSaveConfig}>
          <div className={styles.cardHeader} style={{ marginBottom: 4 }}>
            <h2 className={styles.cardTitle}>Profile & Application Configuration</h2>
          </div>

          <div className={styles.field}>
            <label htmlFor="admin-email" className={styles.label}>Admin Email</label>
            <input
              id="admin-email"
              type="email"
              className={styles.input}
              value={data?.profile?.email || ''}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="admin-name" className={styles.label}>Display Name</label>
            <input
              id="admin-name"
              type="text"
              className={styles.input}
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              minLength={2}
              maxLength={120}
              required
            />
          </div>

          <div className={styles.toggleRow}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Allow Public Registration</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Controls whether new standard users can register via /register.
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Allow public registration"
              checked={allowRegistration}
              onChange={(e) => setAllowRegistration(e.target.checked)}
            />
          </div>

          <div className={styles.toggleRow}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Maintenance Mode</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Temporarily blocks non-admin analysis & brief edits while admins keep full access.
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Enable maintenance mode"
              checked={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.checked)}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="maint-msg" className={styles.label}>Maintenance Message</label>
            <textarea
              id="maint-msg"
              className={styles.textarea}
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              maxLength={300}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className={styles.field}>
              <label htmlFor="session-ttl" className={styles.label}>Session TTL (days)</label>
              <input
                id="session-ttl"
                type="number"
                min={1}
                max={30}
                className={styles.input}
                value={sessionTtlDays}
                onChange={(e) => setSessionTtlDays(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="max-briefs" className={styles.label}>Max Briefs / User</label>
              <input
                id="max-briefs"
                type="number"
                min={5}
                max={500}
                className={styles.input}
                value={maxBriefsPerUser}
                onChange={(e) => setMaxBriefsPerUser(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" size="md" icon={Save} loading={savingConfig}>
              Save Settings
            </Button>
          </div>
        </form>

        <div className={styles.stack}>
          {/* Password Update */}
          <form className={`${styles.card} ${styles.formGrid}`} onSubmit={handlePasswordChange}>
            <div className={styles.cardHeader} style={{ marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={17} style={{ color: 'var(--orbit-500)' }} />
                <h2 className={styles.cardTitle}>Update Admin Password</h2>
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="cur-pass" className={styles.label}>Current Password</label>
              <input
                id="cur-pass"
                type="password"
                className={styles.input}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="new-pass" className={styles.label}>New Password (min 8 chars)</label>
              <input
                id="new-pass"
                type="password"
                className={styles.input}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="conf-pass" className={styles.label}>Confirm New Password</label>
              <input
                id="conf-pass"
                type="password"
                className={styles.input}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" variant="secondary" size="md" loading={savingPassword}>
                Update Password
              </Button>
            </div>
          </form>

          {/* AI & Security Status (Read-Only, Zero Secrets) */}
          <section className={`${styles.card} ${styles.formGrid}`}>
            <div className={styles.cardHeader} style={{ marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={17} style={{ color: 'var(--orbit-500)' }} />
                <h2 className={styles.cardTitle}>AI & Security Configuration</h2>
              </div>
            </div>

            <div className={styles.toggleRow}>
              <span style={{ fontSize: 13 }}>Gemini API Status</span>
              <Badge tone={data?.aiStatus?.geminiConfigured ? 'confirmed' : 'orbit'} mono>
                {data?.aiStatus?.geminiConfigured ? 'CONFIGURED (KEY HIDDEN)' : 'NOT SET (RULE ENGINE)'}
              </Badge>
            </div>
            <div className={styles.toggleRow}>
              <span style={{ fontSize: 13 }}>Configured Gemini Model</span>
              <span className={styles.monoCode}>{data?.aiStatus?.model || 'Unavailable'}</span>
            </div>
            <div className={styles.toggleRow}>
              <span style={{ fontSize: 13 }}>Password Hashing</span>
              <span className={styles.monoCode}>{data?.security?.passwordHashing}</span>
            </div>
            <div className={styles.toggleRow}>
              <span style={{ fontSize: 13 }}>Session Cookie Policy</span>
              <span className={styles.monoCode}>
                {data?.security?.sessionCookieName} · HttpOnly · SameSite={data?.security?.cookieSameSite}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
