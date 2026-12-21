import React, { useState, useEffect, useRef } from 'react';

const CATEGORY_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'retail', label: 'Fashion' },
    { id: 'food', label: 'Dining' },
    { id: 'fun', label: 'Fun' },
    { id: 'banking', label: 'Banking' },
];

const FLOOR_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'ground-floor', label: 'GF' },
    { id: 'first-floor', label: '1F' },
    { id: 'restaurant-floor', label: 'RF' },
];

const CATEGORY_LABEL = {
    retail: 'Fashion',
    food: 'Dining',
    fun: 'Entertainment',
    banking: 'Banking',
};

const FLOOR_LABEL = {
    'ground-floor': 'Ground Floor',
    'first-floor': 'First Floor',
    'restaurant-floor': 'Restaurant Floor',
};

const Sidebar = ({
    stores,
    time,
    date,
    selectedStoreId,
    onStoreSelect,
    resetSignal,
}) => {
    const [searchQuery, setSearchQuery] = useState("");
    const [activeCategory, setActiveCategory] = useState("all");
    const [floorFilter, setFloorFilter] = useState("all");
    const listRef = useRef(null);
    const itemRefs = useRef(new Map());

    // Reset search, filters, and scroll position on idle reset
    useEffect(() => {
        if (!resetSignal) return;
        const t = setTimeout(() => {
            setSearchQuery("");
            setActiveCategory("all");
            setFloorFilter("all");
            if (listRef.current) listRef.current.scrollTop = 0;
        }, 0);
        return () => clearTimeout(t);
    }, [resetSignal]);

    // Smoothly scroll selected store row into view when tapped on the 3D map
    useEffect(() => {
        if (!selectedStoreId) return;
        const el = itemRefs.current.get(selectedStoreId);
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }, [selectedStoreId]);

    const allBrandsRaw = stores.filter((s) =>
        (s.properties.type === 'retail' || s.properties.type === 'food' || s.properties.type === 'fun' || s.properties.type === 'banking') &&
        s.properties.name
    );

    const uniqueBrands = [];
    const seenNames = new Set();

    allBrandsRaw.forEach((store) => {
        const brandName = store.properties.name.trim();
        if (!seenNames.has(brandName)) {
            uniqueBrands.push(store);
            seenNames.add(brandName);
        }
    });

    const filtered = uniqueBrands
        .filter((s) => activeCategory === 'all' || s.properties.type === activeCategory)
        .filter((s) => floorFilter === 'all' || s.properties.floor === floorFilter)
        .filter((s) => s.properties.name.toLowerCase().includes(searchQuery.toLowerCase()))
        .sort((a, b) => a.properties.name.localeCompare(b.properties.name));

    const getLogoName = (id) => id.replace(/-[0-9]$/, '');

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (filtered.length > 0) {
                const firstStore = filtered[0];
                e.target.blur();
                setTimeout(() => {
                    onStoreSelect(firstStore.properties.id);
                }, 100);
            }
        }
    };

    return (
        <aside className="directory-section">
            <header className="directory-header">
                <div className="sidebar-brand-row">
                    <img
                        src="/assets/logos/north-walk-logo.png"
                        alt="The North Walk"
                        className="sidebar-brand-logo"
                    />
                    <div className="kiosk-clock-block">
                        <div className="kiosk-time">{time}</div>
                        {date && <div className="kiosk-date">{date}</div>}
                    </div>
                </div>
            </header>

            <div className="directory-controls">
                <div className="search-container">
                    <svg
                        className="search-icon-svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                    >
                        <circle cx="11" cy="11" r="7.5" />
                        <line x1="20" y1="20" x2="16.4" y2="16.4" />
                    </svg>
                    <input
                        type="text"
                        id="store-search"
                        name="store-search"
                        placeholder="Search directory..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        className="search-input"
                        autoComplete="off"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            className="clear-search"
                            onClick={() => setSearchQuery("")}
                            aria-label="Clear search"
                        >
                            ×
                        </button>
                    )}
                </div>

                <nav className="category-tabs" role="tablist" aria-label="Filter stores by category">
                    {CATEGORY_FILTERS.map((cat) => (
                        <button
                            key={cat.id}
                            type="button"
                            role="tab"
                            aria-selected={activeCategory === cat.id}
                            className={`category-tab-btn ${activeCategory === cat.id ? 'active' : ''}`}
                            onClick={() => setActiveCategory(cat.id)}
                        >
                            {cat.label}
                        </button>
                    ))}
                </nav>

                <div className="directory-subbar">
                    <span className="directory-count">
                        {filtered.length} {filtered.length === 1 ? 'Store' : 'Stores'}
                    </span>
                    <div className="floor-filter-links" role="tablist" aria-label="Filter by floor">
                        {FLOOR_FILTERS.map((fl) => (
                            <button
                                key={fl.id}
                                type="button"
                                role="tab"
                                aria-selected={floorFilter === fl.id}
                                className={`floor-filter-link ${floorFilter === fl.id ? 'active' : ''}`}
                                onClick={() => setFloorFilter(fl.id)}
                            >
                                {fl.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className="store-list" ref={listRef}>
                {filtered.length > 0 ? (
                    filtered.map((store) => {
                        const { id, name, type, floor } = store.properties;
                        const logoFileName = getLogoName(id);
                        const isSelected = selectedStoreId === id;

                        return (
                            <button
                                key={id}
                                type="button"
                                ref={(node) => {
                                    if (node) itemRefs.current.set(id, node);
                                    else itemRefs.current.delete(id);
                                }}
                                className={`store-row ${isSelected ? 'selected' : ''}`}
                                onClick={() => onStoreSelect(id)}
                            >
                                <img
                                    src={store.properties.logo_url || `/assets/logos/${logoFileName}.png`}
                                    className="store-logo"
                                    onError={(e) => {
                                        e.target.onerror = null;
                                        e.target.src = '/assets/logos/default.png';
                                    }}
                                    alt={name}
                                />
                                <div className="store-info">
                                    <span className="store-name">{name}</span>
                                    <span className="store-subtitle">
                                        {CATEGORY_LABEL[type] || 'Retail'} · {FLOOR_LABEL[floor] || 'Ground Floor'}
                                    </span>
                                </div>
                                <span className="store-chevron" aria-hidden="true">›</span>
                            </button>
                        );
                    })
                ) : (
                    <div className="no-results">
                        <p>No stores found{searchQuery ? ` for "${searchQuery}"` : ''}</p>
                        {(searchQuery || activeCategory !== 'all' || floorFilter !== 'all') && (
                            <button
                                type="button"
                                className="reset-filters-btn"
                                onClick={() => {
                                    setSearchQuery("");
                                    setActiveCategory("all");
                                    setFloorFilter("all");
                                }}
                            >
                                Clear filters
                            </button>
                        )}
                    </div>
                )}
            </div>
        </aside>
    );
};

export default Sidebar;
