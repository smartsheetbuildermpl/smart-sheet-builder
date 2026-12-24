'use client';
import { useState } from 'react';
import { MAX_REQUESTED_SIZE_IN } from '../lib/client-design-size';

const inches = value => Number(Number(value).toFixed(3)) || Number(value);
function Dimension({ value, onChange, name, label, disabled }) {
  const [editing, setEditing] = useState(false);
  return <label>{label} (in)
    <input type="number" inputMode="decimal" min="0.001" max={MAX_REQUESTED_SIZE_IN} step="any"
      value={editing || value === '' ? value : inches(value)} disabled={disabled}
      aria-label={label + ' (in) for ' + name} onBlur={() => setEditing(false)}
      onChange={e => { setEditing(true); onChange(e.target.value); }} />
  </label>;
}

export function Quality({ asset, size }) {
  if (!(size.widthIn > 0 && size.heightIn > 0)) return null;
  const ppi = Math.min(asset.crop.w / size.widthIn, asset.crop.h / size.heightIn);
  const label = ppi + 1e-7 >= 300 ? 'Good' : ppi >= 200 ? 'Review' : 'Low resolution';
  return <span className={'portal-quality' + (ppi + 1e-7 < 300 ? ' caution' : '')}>{Math.floor(ppi + 1e-7)} PPI · {label}</span>;
}

export function DesignSummary({ job }) {
  return <div className="portal-summary">
    {job.assets.map(asset => <div key={asset.id}>
      <strong>{asset.name}</strong>
      <span>{inches(asset.widthIn)} × {inches(asset.heightIn)} in · Qty {asset.qty}</span>
      <Quality asset={asset} size={asset} />
    </div>)}
    {job.manifest?.contact && <p>Contact · {job.manifest.contact}</p>}
    {job.manifest?.notes && <p>Notes · {job.manifest.notes}</p>}
  </div>;
}

export function DesignFields({ asset, size, quantity, disabled, changeSize, changeQuantity, duplicate, canDuplicate }) {
  const { name, id } = asset;
  return <div className="client-design-controls">
    <div className="client-size-controls">
      <Dimension label="Width" name={name} value={size.widthIn} disabled={disabled} onChange={v => changeSize(asset,'widthIn',v)} />
      <Dimension label="Height" name={name} value={size.heightIn} disabled={disabled} onChange={v => changeSize(asset,'heightIn',v)} />
      <label className="client-aspect-lock"><input type="checkbox" checked={size.lockAspect} disabled={disabled}
        aria-label={'Lock aspect ratio for ' + name} onChange={e => changeSize(asset,'lockAspect',e.target.checked)} />Lock aspect ratio</label>
    </div>
    <div className="client-quantity" role="group" aria-label={'Quantity for ' + name}>
      <span>Qty</span>
      <div className="client-stepper">
        <button type="button" className="secondary" disabled={disabled || quantity <= 1} aria-label={'Decrease quantity for ' + name} onClick={() => changeQuantity(id,quantity-1)}>−</button>
        <input type="number" inputMode="numeric" min="1" max="500" value={quantity} disabled={disabled} aria-label={'Quantity for ' + name} onChange={e => changeQuantity(id,e.target.value)} />
        <button type="button" className="secondary" disabled={disabled || quantity >= 500} aria-label={'Increase quantity for ' + name} onClick={() => changeQuantity(id,quantity+1)}>+</button>
      </div>
    </div>
    <div className="portal-quality-row">
      <Quality asset={asset} size={size} />
      <button type="button" className="secondary" disabled={disabled || !canDuplicate} onClick={duplicate}>Add another size</button>
    </div>
  </div>;
}
