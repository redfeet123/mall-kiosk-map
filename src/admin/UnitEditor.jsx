import React, { useState, useEffect } from 'react';
import { uploadStoreLogo, saveAdminUnit, deleteAdminUnit } from '../services/mapService';
import { getBrandAccent } from '../data/brandColors';

const STORE_TYPES = [
  { value: 'retail', label: 'Fashion' },
  { value: 'food', label: 'Dining' },
  { value: 'fun', label: 'Entertainment' },
  { value: 'banking', label: 'Banking' },
  { value: 'empty', label: 'Empty Space' },
  { value: 'service', label: 'Facility / Service' },
];

/**
 * Sample the dominant non-white brand color from an uploaded logo image File.
 */
function sampleDominantColor(file) {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 48, 48);
        const { data } = ctx.getImageData(0, 0, 48, 48);
        const chromatic = new Map();
        const neutral = new Map();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128 || (r > 235 && g > 235 && b > 235)) continue;
          const qr = Math.round(r / 16) * 16;
          const qg = Math.round(g / 16) * 16;
          const qb = Math.round(b / 16) * 16;
          const hex = `#${Math.min(255, qr).toString(16).padStart(2, '0')}${Math.min(255, qg).toString(16).padStart(2, '0')}${Math.min(255, qb).toString(16).padStart(2, '0')}`;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const bucket = sat > 35 ? chromatic : neutral;
          bucket.set(hex, (bucket.get(hex) || 0) + 1);
        }

        const pickTop = (map) => {
          let best = null;
          let maxCount = 0;
          map.forEach((cnt, hex) => {
            if (cnt > maxCount) { maxCount = cnt; best = hex; }
          });
          return best;
        };

        resolve(pickTop(chromatic) || pickTop(neutral));
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

const FACILITY_ICONS = [
  { key: 'lift', file: 'elevator', label: 'Elevator' },
  { key: 'stair', file: 'stairs', label: 'Stairs' },
  { key: 'male-restroom', file: 'male-restroom', label: 'Male Restroom' },
  { key: 'female-restroom', file: 'female-restroom', label: 'Female Restroom' },
  { key: 'escalator_up', file: 'escalator_up', label: 'Escalator Up' },
  { key: 'escalator_down', file: 'escalator_down', label: 'Escalator Down' },
  { key: 'entry', file: 'entry', label: 'Entry' },
  { key: 'exit', file: 'exit', label: 'Exit' },
  { key: 'parking', file: 'parking', label: 'Parking' },
];

const getIconFile = (iconKey) => {
  if (!iconKey) return null;
  if (iconKey === 'lift') return 'elevator';
  if (iconKey === 'stair') return 'stairs';
  return iconKey;
};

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
  const [imgFailed, setImgFailed] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    setForm(unit);
    setImgFailed(false);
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
    if (key === 'logo_url' || key === 'icon' || key === 'slug' || key === 'type') {
      setImgFailed(false);
    }
    setForm(next);
    onUnitChange(next);
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatus({ type: '', message: '' });
    try {
      const [url, detectedColor] = await Promise.all([
        uploadStoreLogo(form.slug || 'store', file),
        sampleDominantColor(file),
      ]);
      const next = {
        ...form,
        logo_url: url,
        ...(detectedColor && !form.brand_color ? { brand_color: detectedColor } : {}),
      };
      setImgFailed(false);
      setForm(next);
      onUnitChange(next);
      setStatus({
        type: 'success',
        message: detectedColor && !form.brand_color
          ? `Logo uploaded & brand color (${detectedColor}) detected. Click Save to apply.`
          : 'Logo uploaded. Click Save to apply.',
      });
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
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>

      {form.type !== 'service' && form.type !== 'empty' && (
        <div className="admin-field">
          <label>Brand Boundary Color</label>
          <div className="admin-color-row">
            <input
              type="color"
              className="admin-color-picker"
              value={getBrandAccent(form.slug, form.type, form.brand_color)}
              onChange={(e) => updateField('brand_color', e.target.value)}
              aria-label="Pick brand boundary color"
            />
            <span className="admin-color-hex">
              {getBrandAccent(form.slug, form.type, form.brand_color).toUpperCase()}
              {!form.brand_color && <span className="admin-color-auto"> (Auto)</span>}
            </span>
            {form.brand_color && (
              <button
                type="button"
                className="admin-btn"
                onClick={() => updateField('brand_color', null)}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      <div className="admin-field">
        <label>Description (optional)</label>
        <textarea
          rows={3}
          value={form.description || ''}
          onChange={(e) => updateField('description', e.target.value)}
          placeholder="Shown in the kiosk store details card"
        />
      </div>

      {form.type === 'service' ? (
        <div className="admin-field">
          <label>Facility Icon</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
            {getIconFile(form.icon) ? (
              <img
                key={form.icon}
                className="admin-logo-preview"
                src={`/assets/icons/${getIconFile(form.icon)}.svg`}
                alt={form.icon}
              />
            ) : (
              <div className="admin-logo-empty">No icon</div>
            )}
            <span style={{ fontSize: 13, color: '#475569' }}>
              Choose an icon below to display on the map:
            </span>
          </div>
          <div className="admin-icon-grid">
            {FACILITY_ICONS.map((ic) => (
              <button
                key={ic.key}
                type="button"
                className={`admin-icon-choice ${form.icon === ic.key ? 'active' : ''}`}
                onClick={() => updateField('icon', ic.key)}
                title={ic.label}
              >
                <img src={`/assets/icons/${ic.file}.svg`} alt={ic.label} />
                <span>{ic.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="admin-field">
          <label>Store Logo</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {(() => {
              const cleanSlug = (form.slug || '').replace(/-[0-9]$/, '');
              const previewSrc = form.logo_url || (cleanSlug ? `/assets/logos/${cleanSlug}.png` : '');
              if (!previewSrc || imgFailed) {
                return <div className="admin-logo-empty">No logo</div>;
              }
              return (
                <img
                  key={previewSrc}
                  className="admin-logo-preview"
                  src={previewSrc}
                  onError={() => setImgFailed(true)}
                  alt="logo preview"
                />
              );
            })()}
            <input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" onChange={handleLogoUpload} disabled={uploading} />
          </div>
        </div>
      )}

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

