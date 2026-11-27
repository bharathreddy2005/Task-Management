import { useEffect, useState } from 'react';
import { apiService } from '../../services/api';

const defaults = { name: 'Task follow-ups', description: '', reminder_minutes_before: 60,
  followup_interval_minutes: 15, max_followups: 3, escalate_after_followups: 2,
  response_grace_minutes: 60, admin_escalation_delay_minutes: 60,
  is_active: true, can_send_reminders: true, can_analyze_replies: false,
  can_escalate_to_lead: false, can_escalate_to_admin: false, can_mark_blocked: false };

export function AutomationSettings() {
  const [policies, setPolicies] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>(defaults);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiService.getPolicies().then(rows => {
    setPolicies(rows); setPolicy(rows.find(row => row.is_active) || rows[0] || defaults);
  }).catch(error => setStatus(String(error))); }, []);
  const save = async () => {
    setSaving(true); setStatus('');
    try {
      await apiService.savePolicy(policy);
      const rows = await apiService.getPolicies(); setPolicies(rows);
      setPolicy(rows.find(row => row.id === policy.id) || rows.find(row => row.name === policy.name) || defaults);
      setStatus('Follow-up rules saved.');
    } catch (error) { setStatus(String(error)); }
    finally { setSaving(false); }
  };
  return <section className="glass-panel" style={{ padding: 24 }}>
    <h3>Task follow-up rules</h3>
    <p>Choose the active rule, reminder window and follow-up limits. Disabling reminders stops queued sends.</p>
    <select className="form-input" aria-label="Follow-up policy" value={policy.id || ''} onChange={e => setPolicy(policies.find(p => p.id === Number(e.target.value)) || defaults)}>
      <option value="">New rule</option>{policies.map(p => <option key={p.id} value={p.id}>{p.name}{p.is_active ? ' (active)' : ''}</option>)}
    </select>
    <label style={{ display: 'grid', gap: 6, marginTop: 16 }}>Rule name <input className="form-input" value={policy.name} onChange={e => setPolicy({ ...policy, name: e.target.value })} /></label>
    {([['reminder_minutes_before', 'Remind before deadline (minutes)', 1, 10080],
      ['followup_interval_minutes', 'Time between follow-ups (minutes)', 1, 10080],
      ['max_followups', 'Maximum overdue follow-ups', 0, 20],
      ['escalate_after_followups', 'Escalation threshold', 1, 20],
      ['response_grace_minutes', 'Wait after a response (minutes)', 1, 10080],
      ['admin_escalation_delay_minutes', 'Wait after lead escalation before notifying admins (minutes)', 1, 10080]] as const).map(([key, label, min, max]) =>
      <label key={key} style={{ display: 'grid', gap: 6, marginTop: 16 }}>{label} <input className="form-input" type="number" min={min} max={max} value={policy[key]} onChange={e => setPolicy({ ...policy, [key]: Number(e.target.value) })} /></label>)}
    {([['is_active', 'Use this rule'], ['can_send_reminders', 'Send reminders and overdue follow-ups'],
      ['can_analyze_replies', 'Analyze replies'], ['can_mark_blocked', 'Allow analysis to mark tasks blocked'],
      ['can_escalate_to_lead', 'Notify team lead on escalation'], ['can_escalate_to_admin', 'Notify administrator on escalation']] as const).map(([key, label]) =>
      <label key={key} style={{ display: 'block', marginTop: 12 }}><input type="checkbox" checked={policy[key]} onChange={e => setPolicy({ ...policy, [key]: e.target.checked })} /> {label}</label>)}
    <button className="btn btn-primary" disabled={saving || !policy.name.trim()} onClick={save} style={{ marginTop: 20 }}>{saving ? 'Saving…' : 'Save rules'}</button>
    <p role="status">{status}</p>
  </section>;
}
