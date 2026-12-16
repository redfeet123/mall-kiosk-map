import React, { useState, useEffect } from 'react';
import { uploadStoreLogo, saveAdminUnit, deleteAdminUnit } from '../services/mapService';

const STORE_TYPES = ['retail', 'food', 'fun', 'banking', 'empty', 'service'];

const UnitEditor = ({
  unit,
  actorEmail,
  routeMode,
  placeMode,
  onToggleRouteMode,
  onTogglePlaceMode,
  onUnitChange,
  onSaved,
  onDeleted,
  onCancelDraft,
}) => {
  const [form, setForm] = useState(unit);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    setForm(unit);
    setStatus({ type: '', message: '' });
  }, [unit]);

  if (!form) {
    return (
      <div className="admin-editor-pane">
        <p style={{ color: '#64748b', fontSize: 14 }}>
          Select a unit from the list or click a shop on the floor map to edit it.
        </p>
      </div>
    );
  }

  const updateField = (key, value) => {
    const next = { ...form, [key]: value };
    setForm(next);
    onUnitChange(next);
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatus({ type: '', message: '' });
    try {
      const url = await uploadStoreLogo(form.slug || 'store', file);
      updateField('logo_url', url);
      setStatus({ type: 'success', message: 'Logo uploaded. Click Save to apply.' });
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Logo upload failed.' });
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatus({ type: '', message: '' });
    try {
      const saved = await saveAdminUnit(form, actorEmail, unit.id ? unit : null);
      setStatus({ type: 'success', message: 'Saved! Kiosks will show this update.' });
      onSaved(saved);
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleMarkEmpty = async () => {
    const emptied = {
      ...form,
      name: `EMPTY (${form.slug})`,
      type: 'empty',
      logo_url: null,
      description: null,
    };
    setForm(emptied);
    onUnitChange(emptied);
    setSaving(true);
    try {
      const saved = await saveAdminUnit(emptied, actorEmail, unit.id ? unit : null);
      setStatus({ type: 'success', message: 'Unit marked empty.' });
      onSaved(saved);
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm(`Delete unit "${form.name}"?`)) return;
    setSaving(true);
    try {
      await deleteAdminUnit(form, actorEmail);
      onDeleted(form.id);
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const routeList = Array.isArray(form.route_points)
    ? (Array.isArray(form.route_points[0]) ? form.route_points[0] : form.route_points)
    : [];

  return (
    <form className="admin-editor-pane" onSubmit={handleSave}>
      <h3 style={{ margin: '0 0 14px', fontSize: 17 }}>
        {form.id ? `Edit: ${form.name}` : 'New Kiosk / Unit'}
      </h3>

      {status.message && (
        <div className={status.type === 'error' ? 'admin-error' : 'admin-success'}>
          {status.message}
        </div>
      )}

      <div className="admin-field">
        <label>Store Name</label>
        <input
          required
          value={form.name || ''}
          onChange={(e) => updateField('name', e.target.value)}
          placeholder="e.g. URBANSOLE"
        />
      </div>

      <div className="admin-field">
        <label>Slug (unique ID)</label>
        <input
          required
          value={form.slug || ''}
          onChange={(e) => updateField('slug', e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))}
          placeholder="e.g. urbansole"
        />
      </div>

      <div className="admin-field">
        <label>Category</label>
        <select value={form.type || 'retail'} onChange={(e) => updateField('type', e.target.value)}>
          {STORE_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="admin-field">
        <label>Description (optional)</label>
        <textarea
          rows={3}
          value={form.description || ''}
          onChange={(e) => updateField('description', e.target.value)}
          placeholder="Shown in the kiosk store details card"
        />
      </div>

      <div className="admin-field">
        <label>Store Logo</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            className="admin-logo-preview"
            src={form.logo_url || `/assets/logos/${form.slug}.png`}
            onError={(e) => { e.target.src = '/assets/logos/default.png'; }}
            alt="logo preview"
          />
          <input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" onChange={handleLogoUpload} disabled={uploading} />
        </div>
      </div>

      <div className="admin-field">
        <label>Map Position &amp; Directions ({routeList.length} waypoints)</label>
        <div className="admin-btn-row" style={{ marginTop: 0 }}>
          {!form.id && (
            <button
              type="button"
              className={`admin-btn ${placeMode ? 'admin-btn-primary' : ''}`}
              onClick={onTogglePlaceMode}
            >
              {placeMode ? 'Click Map to Place...' : 'Move on Map'}
            </button>
          )}
          <button
            type="button"
            className={`admin-btn ${routeMode ? 'admin-btn-primary' : ''}`}
            onClick={onToggleRouteMode}
          >
            {routeMode ? 'Done Drawing Route' : 'Draw Route on Map'}
          </button>
          <button
            type="button"
            className="admin-btn"
            onClick={() => updateField('route_points', [])}
            disabled={routeList.length === 0}
          >
            Clear Route
          </button>
        </div>
      </div>

      <div className="admin-btn-row">
        <button type="submit" className="admin-btn admin-btn-primary" disabled={saving || uploading}>
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
        {form.id && form.type !== 'empty' && (
          <button type="button" className="admin-btn" onClick={handleMarkEmpty} disabled={saving}>
            Mark Empty
          </button>
        )}
        {form.id ? (
          <button type="button" className="admin-btn admin-btn-danger" onClick={handleDelete} disabled={saving}>
            Delete
          </button>
        ) : (
          <button type="button" className="admin-btn admin-btn-danger" onClick={onCancelDraft} disabled={saving}>
            Delete Draft
          </button>
        )}
      </div>
    </form>
  );
};

export default UnitEditor;

