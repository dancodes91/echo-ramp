import { Topbar } from '@/components/Topbar';
import { Card } from '@/components/ui/Card';
import { PreviewNote } from '@/components/ui/PreviewNote';

export default function SettingsPage() {
  return (
    <main className="main">
      <Topbar
        title="Settings"
        subtitle="Organisation profile, branding, and environment preferences."
      />
      <PreviewNote />
      <div className="settings-grid">
        <Card title="Organisation">
          <div className="field">
            <label htmlFor="orgName">Organisation name</label>
            <input id="orgName" type="text" defaultValue="Echo Local Dev" disabled />
          </div>
          <div className="field">
            <label htmlFor="orgSlug">Slug</label>
            <input id="orgSlug" type="text" defaultValue="echo-local-dev" disabled />
          </div>
          <div className="field">
            <label htmlFor="billingEmail">Billing email</label>
            <input id="billingEmail" type="email" defaultValue="dev@echo.local" disabled />
          </div>
        </Card>
        <Card title="Branding & environment">
          <div className="field">
            <label htmlFor="theme">Primary theme</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="swatch" aria-hidden />
              <input id="theme" type="text" defaultValue="#2dd4bf" disabled />
            </div>
          </div>
          <div className="field">
            <label htmlFor="env">Default environment</label>
            <select id="env" defaultValue="sandbox" disabled>
              <option value="sandbox">Sandbox</option>
              <option value="production">Production</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="support">Support URL</label>
            <input id="support" type="url" defaultValue="https://echo.local/support" disabled />
          </div>
          <button className="btn btn--primary" type="button" disabled>
            Save changes
          </button>
        </Card>
      </div>
    </main>
  );
}
