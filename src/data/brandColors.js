/**
 * Authentic brand color schemes sampled from each store's official logo,
 * shared between the 3D floor map boundary walls and the /admin preview.
 */
export const BRAND_COLORS = {
    urbansole:          { wall: 0x0b56a6, fill: 0xdbeafe, badge: '#0b56a6' },
    sketchers:          { wall: 0x0a2a54, fill: 0xdce7f5, badge: '#0a2a54' },
    ndure:              { wall: 0xb01438, fill: 0xfae1e7, badge: '#b01438' },
    levis:              { wall: 0xc8102e, fill: 0xfce2e6, badge: '#c8102e' },
    hush_puppies:       { wall: 0x3b3832, fill: 0xf0e9dc, badge: '#3b3832' },
    bata:               { wall: 0xe30613, fill: 0xfee2e4, badge: '#e30613' },
    stylo:              { wall: 0xe0007a, fill: 0xfce1f0, badge: '#e0007a' },
    companion:          { wall: 0x2d343e, fill: 0xe6e9ee, badge: '#2d343e' },
    walk_eaze:          { wall: 0x4b5563, fill: 0xeaecef, badge: '#4b5563' },
    mcdonalds:          { wall: 0xd99600, fill: 0xfef3c7, badge: '#c27803' },
    froth:              { wall: 0x6b18f0, fill: 0xede9fe, badge: '#6b18f0' },
    engine:             { wall: 0xe11d2a, fill: 0xfee2e4, badge: '#e11d2a' },
    'shahzaib-saeed':   { wall: 0x1f242c, fill: 0xeeeae0, badge: '#1f242c' },
    'habib-metro-bank': { wall: 0x007a3d, fill: 0xdcfce7, badge: '#007a3d' },
    'bed-bath':         { wall: 0x255485, fill: 0xe0ecf8, badge: '#255485' },
    login:              { wall: 0x262a30, fill: 0xe5e7eb, badge: '#262a30' },
    'peak-a-bear':      { wall: 0xf25420, fill: 0xffedd5, badge: '#f25420' },
    sujing:             { wall: 0xb5922b, fill: 0xf6efd7, badge: '#9a7818' },
    angeethi:           { wall: 0x6e5638, fill: 0xf3ece1, badge: '#6e5638' },
    'dinning-table':    { wall: 0x3a322d, fill: 0xede8e3, badge: '#3a322d' },
};

const CATEGORY_FALLBACK_HEX = {
    retail: '#3A6A95',
    food: '#cf6a54',
    fun: '#8a67ab',
    banking: '#3b7886',
};

/**
 * Normalize a 6-digit hex color string (e.g. '#e0007a'), returning null if invalid.
 *
 * @param {string | null | undefined} hex
 * @returns {string | null}
 */
export function normalizeHexColor(hex) {
    if (typeof hex !== 'string') return null;
    const trimmed = hex.trim();
    const match = trimmed.match(/^#?([0-9a-fA-F]{6})$/);
    return match ? `#${match[1].toLowerCase()}` : null;
}

/**
 * Derive a matching 3D wall + soft pastel interior fill + badge color scheme
 * from any custom hex color picked in /admin.
 *
 * @param {string} hex
 * @returns {{ wall: number, fill: number, fillHex: string, badge: string } | null}
 */
export function deriveBrandScheme(hex) {
    const clean = normalizeHexColor(hex);
    if (!clean) return null;
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);

    // Blend 85% white + 15% brand color for a refined pastel floor fill
    const fr = Math.round(255 * 0.85 + r * 0.15);
    const fg = Math.round(255 * 0.85 + g * 0.15);
    const fb = Math.round(255 * 0.85 + b * 0.15);
    const fillHex = `#${fr.toString(16).padStart(2, '0')}${fg.toString(16).padStart(2, '0')}${fb.toString(16).padStart(2, '0')}`;

    return {
        wall: (r << 16) | (g << 8) | b,
        fill: (fr << 16) | (fg << 8) | fb,
        fillHex,
        badge: clean,
    };
}

/**
 * Return the hex accent color for any store ID + optional custom brand_color + category type.
 *
 * @param {string} id
 * @param {string} [type]
 * @param {string | null} [customColor]
 * @returns {string}
 */
export function getBrandAccent(id, type = 'retail', customColor = null) {
    const validCustom = normalizeHexColor(customColor);
    if (validCustom) return validCustom;
    const raw = (id || '').toLowerCase();
    const normalized = raw.replace(/-[0-9]$/, '');
    const brand = BRAND_COLORS[raw] || BRAND_COLORS[normalized];
    if (brand) return brand.badge;
    return CATEGORY_FALLBACK_HEX[type] || '#3A6A95';
}

/**
 * Return { stroke, fill } hex strings for the 2D /admin SVG preview map.
 *
 * @param {string} slug
 * @param {string} type
 * @param {string | null} [customColor]
 * @returns {{ stroke: string, fill: string }}
 */
export function getAdminUnitColors(slug, type, customColor = null) {
    if (type === 'service') return { stroke: '#3A6A95', fill: '#e3edf6' };
    if (type === 'empty') return { stroke: '#94a3b8', fill: '#ebe8e0' };

    const custom = deriveBrandScheme(customColor);
    if (custom) return { stroke: custom.badge, fill: custom.fillHex };

    const raw = (slug || '').toLowerCase();
    const normalized = raw.replace(/-[0-9]$/, '');
    const preset = BRAND_COLORS[raw] || BRAND_COLORS[normalized];
    if (preset) {
        return {
            stroke: preset.badge,
            fill: `#${preset.fill.toString(16).padStart(6, '0')}`,
        };
    }

    const fallback = deriveBrandScheme(CATEGORY_FALLBACK_HEX[type] || '#3A6A95');
    return { stroke: fallback.badge, fill: fallback.fillHex };
}
