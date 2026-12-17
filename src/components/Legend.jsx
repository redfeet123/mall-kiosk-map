import React from 'react';

const LEGEND_ITEMS = [
    { id: 'elevator', label: 'Elevator' },
    { id: 'entry', label: 'Entry' },
    { id: 'escalator_up', label: 'Escalator (Up)' },
    { id: 'escalator_down', label: 'Escalator (Down)' },
    { id: 'exit', label: 'Exit' },
    { id: 'parking', label: 'Parking' },
    { id: 'stairs', label: 'Stairs' },
    { id: 'male-restroom', label: 'Male Restroom' },
    { id: 'female-restroom', label: 'Female Restroom' },
];

const Legend = () => {
    return (
        <div id="map-legend">
            <h3 style={{
                fontSize: '20px',
                marginBottom: '15px',
                color: '#334155',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '8px'
            }}>
                Mall Directory
            </h3>

            <div className="legend-group">
                {LEGEND_ITEMS.map((item) => (
                    <div key={item.id} className="legend-item">
                        <img
                            src={`/assets/icons/${item.id}.svg`}
                            className="legend-icon"
                            alt={item.label}
                            onError={(e) => { e.target.style.display = 'none'; }}
                        />
                        <span>{item.label}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default Legend;
