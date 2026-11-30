// DishDetail — modal opened when a guest taps a dish in the (flat 2D) menu.
// Shows the dish as an interactive 3D model, plus description, spice, size,
// price, quantity and Add to cart. The 3D component is lazy-loaded so the
// menu itself stays fast and Three.js is only downloaded when a dish opens.
import { Suspense, lazy, useMemo, useState } from 'react';
import { rs } from './api.js';

const Dish3D = lazy(() => import('./Dish3D.jsx'));

export default function DishDetail({ dish, onClose, onAdd }) {
  const sizes = dish.sizes || [];
  const [sizeLabel, setSizeLabel] = useState(sizes[0]?.label || '');
  const [qty, setQty] = useState(1);
  const size = useMemo(() => sizes.find((s) => s.label === sizeLabel) || sizes[0] || { label: '', add: 0 }, [sizes, sizeLabel]);
  const unit = dish.price + (size.add || 0);

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={dish.name}>
      <div className="dish-modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <Suspense fallback={<div className="dish3d-fallback"><div className="dish3d-emoji">{dish.emoji}</div><p className="muted">Loading 3D dish…</p></div>}>
          <Dish3D dish={dish} />
        </Suspense>
        <div className="dish-modal-body">
          <h2>{dish.emoji} {dish.name}</h2>
          <p>{dish.veg ? <span className="veg">● veg</span> : <span className="nonveg">● non-veg</span>} · 🌶️ {dish.spice} · {dish.station}{dish.deal ? ` · 🔥 ${dish.deal}` : ''}</p>
          <p className="muted">{dish.description}</p>
          {sizes.length > 0 && (
            <div className="sizes">
              {sizes.map((s) => (
                <button key={s.label} className={`chip ${s.label === size.label ? 'on' : ''}`} onClick={() => setSizeLabel(s.label)}>
                  {s.label}{s.add ? ` (+${rs(s.add)})` : ''}
                </button>
              ))}
            </div>
          )}
          <div className="dish-modal-row">
            <span className="dish-modal-price">{rs(unit)} {size.label ? `· ${size.label}` : ''}</span>
            <span className="qty-stepper">
              <button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease quantity">−</button>
              <b>{qty}</b>
              <button onClick={() => setQty((q) => Math.min(12, q + 1))} aria-label="Increase quantity">+</button>
            </span>
          </div>
          <button className="btn primary big" onClick={() => onAdd(dish, size.label, qty)}>
            Add {qty} to cart — {rs(unit * qty)}
          </button>
          <p className="muted dish-modal-note">Tap anywhere outside this card to close. The menu stays 2D — only the dish you open is in 3D.</p>
        </div>
      </div>
    </div>
  );
}
