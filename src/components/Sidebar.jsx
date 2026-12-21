import React, { useState, useEffect, useRef } from 'react';

const CATEGORY_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'retail', label: 'Fashion' },
    { id: 'food', label: 'Dining' },
    { id: 'fun', label: 'Entertainment' },
    { id: 'banking', label: 'Banking' },
];

const Sidebar = ({ stores, time, selectedStoreId, onStoreSelect, resetSignal }) => {
    const [searchQuery, setSearchQuery] = useState("");
    const [activeCategory, setActiveCategory] = useState("all");
    const listRef = useRef(null);

    // Reset search, category filter, and scroll position on idle reset
    useEffect(() => {
        if (!resetSignal) return;
        const t = setTimeout(() => {
            setSearchQuery("");
            setActiveCategory("all");
            if (listRef.current) listRef.current.scrollTop = 0;
        }, 0);
        return () => clearTimeout(t);
    }, [resetSignal]);

    const allBrandsRaw = stores.filter(s =>
        (s.properties.type === 'retail' || s.properties.type === 'food' || s.properties.type === 'fun' || s.properties.type === 'banking') &&
        s.properties.name
    );

    const uniqueBrands = [];
    const seenNames = new Set();

    allBrandsRaw.forEach(store => {
        const brandName = store.properties.name.trim();
        if (!seenNames.has(brandName)) {
            uniqueBrands.push(store);
            seenNames.add(brandName);
        }
    });

    const filtered = uniqueBrands
        .filter(s => activeCategory === 'all' || s.properties.type === activeCategory)
        .filter(s => s.properties.name.toLowerCase().includes(searchQuery.toLowerCase()))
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
                    <div className="kiosk-time">{time}</div>
                </div>
                <h1>STORES &amp; DINING</h1>
                <div className="search-container">
                    <input
                        type="text"
                        id="store-search"
                        name="store-search"
                        placeholder="Search for brands..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        className="search-input"
                        autoComplete="off"
                    />
                    {searchQuery && (
                        <button className="clear-search" onClick={() => setSearchQuery("")}>×</button>
                    )}
                </div>

                <div className="category-filter-bar" role="tablist" aria-label="Filter stores by category">
                    {CATEGORY_FILTERS.map((cat) => (
                        <button
                            key={cat.id}
                            type="button"
                            role="tab"
                            aria-selected={activeCategory === cat.id}
                            className={`category-pill-btn ${activeCategory === cat.id ? 'active' : ''}`}
                            onClick={() => setActiveCategory(cat.id)}
                        >
                            {cat.label}
                        </button>
                    ))}
                </div>
            </header>

            <div className="store-list" ref={listRef}>
                {filtered.length > 0 ? (
                    filtered.map(store => {
                        const { id, name, type } = store.properties;
                        const logoFileName = getLogoName(id);
                        const isSelected = selectedStoreId === id;

                        return (
                            <div
                                key={id}
                                className={`store-item ${isSelected ? 'selected' : ''}`}
                                onClick={() => onStoreSelect(id)}
                            >
                                <div className="logo-wrapper">
                                    <img
                                        src={store.properties.logo_url || `/assets/logos/${logoFileName}.png`}
                                        className="store-logo"
                                        onError={(e) => {
                                            e.target.onerror = null;
                                            e.target.src = '/assets/logos/default.png';
                                        }}
                                        alt={name}
                                    />
                                </div>
                                <div className="store-info">
                                    <span className="store-name">{name}</span>
                                    <div className="store-meta-row">
                                        <span className={`store-category-pill ${type}`}>
                                            {type === 'food' ? 'Dining' :
                                             type === 'fun' ? 'Entertainment' :
                                             type === 'banking' ? 'Banking' : 'Fashion'}
                                        </span>
                                        <span className="store-floor-badge">
                                            {store.properties.floor === 'ground-floor' ? 'GF' :
                                             store.properties.floor === 'first-floor' ? '1F' : 'RF'}
                                        </span>
                                    </div>
                                </div>
                                <div className="arrow-icon">→</div>
                            </div>
                        );
                    })
                ) : (
                    <div className="no-results">
                        <p>No brands found{searchQuery ? ` matching "${searchQuery}"` : ' in this category'}</p>
                    </div>
                )}
            </div>
        </aside>
    );
};

export default Sidebar;
