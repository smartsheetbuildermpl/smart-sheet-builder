'use client';
import { useState } from 'react';

export default function PortalBranding({ config, setConfig }) {
  const [error, setError] = useState('');
  async function chooseLogo(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 4194304) throw Error();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 96 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const logo = canvas.toDataURL('image/png');
      setConfig(previous => ({ ...previous, logo }));
    } catch { setError('Choose a PNG or JPEG logo up to 4 MiB.'); }
  }
  return <details className="portal-brand-editor">
    <summary>Public logo, contact & upload instructions</summary>
    <label>Shop logo · PNG or JPEG up to 4 MiB<input type="file" accept="image/png,image/jpeg" onChange={chooseLogo} /></label>
    {error && <p role="alert">{error}</p>}
    {config.logo && <div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={config.logo} alt="Shop logo" width="48" height="48" style={{ objectFit:'contain' }} />
      <button type="button" className="secondary" onClick={() => setConfig({ ...config, logo:'' })}>Remove logo</button>
    </div>}
    <label>Public shop contact<input maxLength={120} value={config.shopContact || ''} onChange={e => setConfig({ ...config, shopContact:e.target.value })} /></label>
    <label>Instructions for clients<textarea maxLength={360} rows={3} value={config.instructions || ''} onChange={e => setConfig({ ...config, instructions:e.target.value })} /></label>
  </details>;
}
