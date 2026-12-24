'use client';
import './portal.css';
import { useEffect, useRef, useState } from 'react';
import ClientJobPreview from '../../components/ClientJobPreview';
import PrintLayoutLoading from '../../components/PrintLayoutLoading';
import { machineLabel } from '../../lib/client-upload-profiles';
import { DesignFields, DesignSummary } from '../../components/PortalDesign';
import { defaultDesignSize, validDesignSize } from '../../lib/client-design-size';
import { PROXY_UPLOAD_BYTES, uploadLimits, uploadProblem, outputProblem } from '../../lib/client-portal-limits';

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const activeUploadStates = new Set(['Preparing upload', 'Uploading', 'Processing']);

export default function ClientUpload({ params }) {
  const [shop, setShop] = useState(''),
    [uploadProfile, setUploadProfile] = useState(null),
    [contact, setContact] = useState(''),
    [notes, setNotes] = useState(''),
    [touched, setTouched] = useState(false),
    [saved, setSaved] = useState(null),
    [canSave, setCanSave] = useState(true),
    [now, setNow] = useState(Date.now()),
    [finished, setFinished] = useState(false),
    [job, setJob] = useState(null),
    [session, setSession] = useState(''),
    [urls, setUrls] = useState({}),
    [uploads, setUploads] = useState({}),
    [reference, setReference] = useState(''),
    [quantities, setQuantities] = useState({}),
    [sizes, setSizes] = useState({}),
    [busy, setBusy] = useState(false),
    [operation, setOperation] = useState(''),
    [previewBusy, setPreviewBusy] = useState(false),
    [previewReady, setPreviewReady] = useState(false),
    [retryPreview, setRetryPreview] = useState(false),
    [error, setError] = useState(''),
    [errorCode, setErrorCode] = useState(''),
    [message, setMessage] = useState(''),
    [dirty, setDirty] = useState(true);
  const objects = useRef([]),
    actionController = useRef(null),
    requests = useRef(new Set()),
    fileInput = useRef(null),
    reviewPanel = useRef(null),
    page = useRef(null),
    storageKey = 'ssb:client-draft:' + params.token,
    uploadQueue = useRef(Promise.resolve()),
    sessionRef = useRef(session),
    uploadsRef = useRef(uploads),
    uploadSerial = useRef(0),
    allReadyNotice = useRef(''),
    base = `/api/client-upload/${params.token}`;
  sessionRef.current = session;
  uploadsRef.current = uploads;

  useEffect(() => {
    let live = true;
    const allocated = objects.current;
    const pendingRequests = requests.current;
    fetch(base, { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({ code: 'portal_configuration_error', message: 'The upload portal is not deployed or could not be reached. Please contact the shop.' }));
        if (!r.ok) throw Object.assign(Error(d.message), { code: d.code });
        if (!live) return;
        try {
          const draft = JSON.parse(sessionStorage.getItem(storageKey));
          if (draft?.session && Date.parse(draft.expiry) > Date.now()) setSaved(draft);
          else sessionStorage.removeItem(storageKey);
        } catch { setCanSave(false); }
        setShop(d.shopName);
        setUploadProfile({ ...d, name:d.profileName || 'Legacy / Default Profile', limits:d.limits || uploadLimits() });
      })
      .catch((e) => {
        if (live) { setError(e.message); setErrorCode(e.code || 'portal_configuration_error'); }
      });
    return () => {
      live = false;
      actionController.current?.abort();
      pendingRequests.forEach(controller => controller.abort());
      allocated.forEach(URL.revokeObjectURL);
    };
  }, [base, storageKey]);

  useEffect(() => {
    if (!job || !session || saved || job.confirmed_at) return;
    const tick = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(tick);
  }, [job, session, saved]);

  const expired = Boolean(job && now >= Date.parse(job.expires_at));
  useEffect(() => {
    if (!job || !session || saved) return;
    try {
      if (job.confirmed_at || expired) { sessionStorage.removeItem(storageKey); return; }
      const pending = Object.values(uploads).filter(e => !e.assetId).map(e => ({ id:e.reservationId, name:e.name }));
      sessionStorage.setItem(storageKey, JSON.stringify({
        session, expiry:job.expires_at, reference, contact, notes, quantities, sizes, pending
      }));
    } catch { setCanSave(false); }
  }, [storageKey, job, session, saved, expired, reference, contact, notes, quantities, sizes, uploads]);

  async function resume() {
    const { job: draft, pending } = await call('resume', {}, saved.session);
    const entries = {}, links = {};
    if (!draft.confirmed_at) {
      try {
        for (const asset of draft.assets) {
          const blob = await transfer(base + '?action=draft-file', {
            method:'POST', headers:{ 'Content-Type':'application/json', 'x-client-submission':saved.session },
            body:JSON.stringify({ id:asset.id })
          }, async response => {
            if (!response.ok) throw Error('Could not restore artwork. Please retry.');
            return response.blob();
          });
          const file = new File([blob], asset.name, { type:'image/png' });
          const url = URL.createObjectURL(file);
          links[asset.id] = url;
          entries[asset.id] = { id:asset.id, reservationId:asset.id, file, url, name:asset.name, assetId:asset.id, state:'Ready' };
        }
      } catch (e) { Object.values(links).forEach(URL.revokeObjectURL); throw e; }
      for (const { id, name } of [...pending, ...saved.pending]) {
        if (!entries[id]) entries[id] = { id, reservationId:id, name, state:'Failed', error:'Interrupted upload. Remove it, then select the file again.' };
      }
    }
    objects.current.push(...Object.values(links));
    setJob(draft); setUrls(links); setSession(saved.session); sessionRef.current = saved.session;
    setUploads(entries); uploadsRef.current = entries;
    setReference(saved.reference); setContact(saved.contact); setNotes(saved.notes);
    setSizes(saved.sizes); setQuantities(saved.quantities);
    setSaved(null); setTouched(false); setDirty(true);
  }

  useEffect(() => {
    const entries = Object.values(uploads);
    if (!entries.length || entries.some((entry) => activeUploadStates.has(entry.state)) || entries.some((entry) => entry.state === 'Failed')) return;
    const ready = entries.map((entry) => entry.id).sort().join('|');
    if (ready !== allReadyNotice.current) {
      allReadyNotice.current = ready;
      setMessage('All designs are ready for preview.');
    }
  }, [uploads]);

  async function transfer(url, options, consume = response => response) {
    const controller = new AbortController(), parent = actionController.current?.signal;
    const abort = () => controller.abort();
    parent?.addEventListener('abort', abort, { once: true });
    requests.current.add(controller);
    const timer = setTimeout(abort, 90000);
    try { return await consume(await fetch(url, { ...options, signal: controller.signal })); }
    catch (e) { if (controller.signal.aborted) throw Error('The request took too long or was cancelled. Your designs are still here; please retry.'); throw e; }
    finally { clearTimeout(timer); parent?.removeEventListener('abort', abort); requests.current.delete(controller); }
  }
  async function call(action, body, token = sessionRef.current, headers = {}) {
    return transfer(`${base}?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-submission': token, ...headers },
      body: body instanceof File ? body : JSON.stringify(body || {})
    }, async r => {
      const d = await r.json().catch(() => ({ code: 'portal_configuration_error', message: 'The upload portal could not be reached. Please retry later.' }));
      if (!r.ok) throw Object.assign(Error(d.message), { code: d.code, resetUpload: d.resetUpload });
      return d;
    });
  }

  async function run(fn, kind = '') {
    if (actionController.current) return;
    const controller = new AbortController();
    actionController.current = controller;
    setBusy(true); setOperation(kind); setRetryPreview(false); setError(''); setErrorCode(''); setMessage('');
    try { await fn(); }
    catch (e) { if (!controller.signal.aborted) { page.current?.scrollTo(0,0); setError(e.message); setErrorCode(e.code || 'portal_request_failed'); setRetryPreview(kind === 'preview'); } }
    finally { actionController.current = null; if (!controller.signal.aborted) { setBusy(false); setOperation(''); } }
  }

  function generatePreview() {
    if (cannotPreview) return;
    setPreviewReady(false);
    setDirty(true);
    run(async () => {
      const d = await call('preview', { reference, contact, notes, quantities: job.assets.map(asset => ({ id: asset.id, qty: quantities[asset.id] ?? 1, widthIn: Number(designSize(asset).widthIn), heightIn: Number(designSize(asset).heightIn) })) });
      setPreviewBusy(true); setJob(d.job); setDirty(false);
      if (window.matchMedia('(max-width: 840px)').matches)
        requestAnimationFrame(() => reviewPanel.current?.scrollIntoView({ block:'start' }));
    }, 'preview');
  }

  function patchUpload(id, patch) {
    setUploads((current) => current[id] ? { ...current, [id]: { ...current[id], ...patch } } : current);
  }

  async function validatePng(file) {
    const limits = uploadProfile?.limits || uploadLimits();
    const invalid = reason => Error(uploadProblem(file.name, file.size, reason, limits, currentUploadedBytes()));
    if (!/\.png$/i.test(file.name) || file.size > limits.maxFileBytes) throw invalid('Choose a static PNG within the per-file upload limit.');
    const sig = new Uint8Array(await file.slice(0, 33).arrayBuffer());
    if (sig.length < 33 || !pngSignature.every((byte, index) => sig[index] === byte)) throw invalid('This file is not a PNG.');
    const header = new DataView(sig.buffer), w = header.getUint32(16), h = header.getUint32(20);
    if (!w || !h || w > 32767 || h > 32767 || w * h > 128000000 || sig[24] !== 8) {
      throw invalid('Use an 8-bit PNG within the portal source safety limit (128 megapixels and 32767 pixels per side). The source will not be downscaled.');
    }
    // Full CRC/decode/alpha validation is authoritative on the server. Do not
    // decode a full-size client bitmap merely to upload untouched file bytes.
  }

  async function uploadOne(id) {
    const entry = uploadsRef.current[id];
    if (!entry) return;
    patchUpload(id, { state: 'Preparing upload', error: '' });
    try {
      await validatePng(entry.file);
      let token = sessionRef.current;
      if (!token) {
        const created = await call('create');
        token = created.submission;
        sessionRef.current = token;
        setSession(token);
        setJob(created.job);
      }
      patchUpload(id, { state: 'Uploading' });
      let d;
      if (entry.file.size <= PROXY_UPLOAD_BYTES) {
        d = await call('upload', entry.file, token, { 'Content-Type': 'image/png', 'x-file-name': encodeURIComponent(entry.name), 'x-upload-id': entry.reservationId });
      } else {
        const started = await call('upload-start', { id: entry.reservationId, name: entry.name, bytes: entry.file.size }, token);
        if (started.job) d = started;
        else {
          const response = await transfer(started.url, { method: 'PUT', headers: { 'Content-Type': 'image/png', 'x-upsert': 'false' }, body: entry.file });
          // A lost previous response may mean the immutable upload already
          // exists. Finalize verifies its exact bytes before marking it ready.
          patchUpload(id, { state: 'Processing' });
          try { d = await call('upload-finish', { id: entry.reservationId }, token); }
          catch (e) {
            if (!response.ok) throw Error(uploadProblem(entry.name, entry.file.size, `Private storage rejected the transfer (HTTP ${response.status}). Retry; if it persists, ask the shop to check its upload-limit migration.`));
            throw e;
          }
        }
      }
      const asset = d.job.assets.find(a => a.id === entry.reservationId);
      patchUpload(id, { state: 'Processing', assetId: asset.id });
      // The server has completed validation and private storage before it responds.
      await Promise.resolve();
      setUrls((current) => ({ ...current, [asset.id]: entry.url }));
      setQuantities((current) => ({ ...current, [asset.id]: current[asset.id] ?? 1 }));
      setSizes((current) => ({ ...current, [asset.id]: { ...defaultDesignSize(asset), lockAspect: true } }));
      setJob(d.job);
      setDirty(true);
      patchUpload(id, { state: 'Ready', assetId: asset.id });
    } catch (e) {
      patchUpload(id, { state: 'Failed', ...(e.resetUpload ? { reservationId:crypto.randomUUID() } : {}), error: e.message || 'Upload failed. Check your connection and retry.' });
      setMessage('An upload failed. Retry or remove that file to continue.');
    }
  }

  function enqueueUpload(id) {
    uploadQueue.current = uploadQueue.current.then(() => uploadOne(id)).catch(() => undefined);
  }

  function upload(files) {
    if (!files.length || busy || expired) return;
    if (files.length + Object.keys(uploadsRef.current).length > limits.maxFiles) {
      page.current?.scrollTo(0,0);
      setError('Select up to ' + limits.maxFiles + ' designs in total. No new files were added.');
      return;
    }
    setDirty(true);
    setError(''); setErrorCode(''); setMessage('Preparing your designs for upload…');
    const entries = files.map((file) => {
      const id = `upload-${++uploadSerial.current}`, url = URL.createObjectURL(file);
      objects.current.push(url);
      return [id, { id, reservationId: crypto.randomUUID(), name: file.name, file, url, state: 'Preparing upload', error: '' }];
    });
    uploadsRef.current = { ...uploadsRef.current, ...Object.fromEntries(entries) };
    setUploads((current) => ({ ...current, ...Object.fromEntries(entries) }));
    entries.forEach(([id]) => enqueueUpload(id));
  }

  function retryUpload(id) {
    patchUpload(id, { state:'Preparing upload' });
    setMessage('Retrying upload…'); enqueueUpload(id);
  }
  function removeUpload(entry) {
    run(async () => {
      const id = entry.assetId || entry.reservationId;
      if (session) {
        const d = await call('remove', { id });
        setJob(d.job);
      }
      if (entry.url) {
        URL.revokeObjectURL(entry.url);
        objects.current = objects.current.filter(url => url !== entry.url);
      }
      const without = (map, key) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));
      setUploads(current => without(current,entry.id));
      setUrls(current => without(current,id));
      setSizes(current => without(current,id));
      setQuantities(current => without(current,id));
      setDirty(true);
    });
  }
  function changeQuantity(id, value) {
    const next = Math.max(1, Math.min(500, Number.parseInt(value, 10) || 1));
    setQuantities((current) => ({ ...current, [id]: next })); setDirty(true);
  }
  function startAnother() {
    if (actionController.current || hasUploadsInFlight) return;
    try { sessionStorage.removeItem(storageKey); } catch { setCanSave(false); }
    setContact(''); setNotes(''); setTouched(false); setSaved(null); setNow(Date.now());
    page.current?.scrollTo(0,0);
    objects.current.forEach(URL.revokeObjectURL); objects.current = [];
    setJob(null); setSession(''); sessionRef.current = ''; setUrls({}); setUploads({}); uploadsRef.current = {};
    setQuantities({}); setSizes({}); setReference(''); setDirty(true); setPreviewBusy(false); setPreviewReady(false);
    setRetryPreview(false); setError(''); setErrorCode(''); setMessage(''); setFinished(false); allReadyNotice.current = '';
  }

  const hasUploadsInFlight = Object.values(uploads).some((entry) => activeUploadStates.has(entry.state));
  function currentUploadedBytes() {
    return (job?.assets || []).reduce((total, asset) => total + (Number(asset.bytes) || 0), 0);
  }
  const limits = uploadProfile?.limits || uploadLimits();
  const remainingUploadBytes = Math.max(0, limits.maxTotalBytes - currentUploadedBytes());
  const invalidReference = !reference.trim() || /[\u0000-\u001f\u007f]/.test(reference);
  function designSize(asset) { return sizes[asset.id] || { ...defaultDesignSize(asset), lockAspect: true }; }
  function changeSize(asset, field, value) {
    setSizes(current => {
      const next = { ...(current[asset.id] || { ...defaultDesignSize(asset), lockAspect: true }), [field]: value };
      const aspect = asset.crop.w / asset.crop.h;
      if (field === 'lockAspect' && value && Number(next.widthIn) > 0) next.heightIn = Number((Number(next.widthIn) / aspect).toFixed(6));
      else if (next.lockAspect && field !== 'lockAspect' && Number(value) > 0) {
        next[field === 'widthIn' ? 'heightIn' : 'widthIn'] = Number((field === 'widthIn' ? Number(value) / aspect : Number(value) * aspect).toFixed(6));
      }
      return { ...current, [asset.id]: next };
    });
    setDirty(true);
  }
  const invalidSizes = (job?.assets || []).some(a => !validDesignSize({ widthIn: Number(designSize(a).widthIn), heightIn: Number(designSize(a).heightIn) }));
  const uploadByAsset = Object.values(uploads).reduce((index, entry) => {
    if (entry.assetId) index[entry.assetId] = entry;
    return index;
  }, {});
  const pendingEntries = Object.values(uploads).filter((entry) => !entry.assetId);
  const finalOutputWarning = job?.manifest?.sheets.map((_, i) => outputProblem(job.manifest, i, job.assets)).find(Boolean);

  const failed = pendingEntries.some(entry => entry.state === 'Failed');
  const assets = job?.assets || [];
  const pieces = assets.reduce((sum,a) => sum + (quantities[a.id] ?? 1), 0);
  const cannotPreview = busy || previewBusy || hasUploadsInFlight || failed || expired || pieces > limits.maxPieces || invalidSizes || invalidReference || !assets.length;
  const reviewing = Boolean(job?.manifest && !dirty);
  const step = job?.confirmed_at ? 3 : reviewing ? 2 : 1;
  function applyAll(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const width = form.get('width'), qty = form.get('qty');
    for (const asset of assets) {
      if (width) {
        changeSize(asset, 'lockAspect', true);
        changeSize(asset, 'widthIn', width);
      }
      if (qty) changeQuantity(asset.id, qty);
    }
  }
  function confirm() {
    if (cannotPreview || !previewReady || !reviewing || !uploadProfile.canConfirm) return;
    run(async () => {
      const d = await call('confirm', { revision: job.revision });
      setJob(d.job); setMessage(''); page.current?.scrollTo(0,0);
    }, 'confirm');
  }

  return <main className="client-page portal-page" ref={page}>
    <header>
      <div className="portal-shop">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {uploadProfile?.logo ? <img src={uploadProfile.logo} alt="" /> : <span aria-hidden="true">{shop.slice(0,1).toUpperCase() || 'S'}</span>}
        <div><strong>{shop || 'Smart Sheet Builder'}</strong>{uploadProfile?.shopContact && <small>{uploadProfile.shopContact}</small>}</div>
      </div>
      <span className="portal-platform">Smart Sheet Builder</span>
    </header>
    {shop && <>
      <div className="portal-heading">
        <h1>{job?.profile_name || uploadProfile.name}</h1>
        <span className="client-profile-badge">{machineLabel(job?.machine || uploadProfile.machine)}</span>
      </div>
      <ol className="portal-steps" aria-label="Submission progress">
        {['Upload & size','Review','Receipt'].map((label,i) =>
          <li key={label} aria-current={step === i+1 ? 'step' : undefined} className={step > i+1 ? 'complete' : ''}>
            <span>{step > i+1 ? '✓' : i+1}</span>{label}
          </li>)}
      </ol>
      {!uploadProfile.canConfirm && !job?.confirmed_at && <div className="portal-warning" role="alert">
        This shop can only preview designs right now. Contact the shop before uploading. Sending is unavailable until email is configured.
        <button className="secondary" onClick={() => location.reload()}>Check again</button>
      </div>}
    </>}
    {error && <p role="alert" className="client-error">{error}</p>}
    {retryPreview && <button type="button" className="secondary" disabled={busy || previewBusy} onClick={generatePreview}>Retry preview</button>}
    {message && !failed && !reviewing && !job?.confirmed_at && <p role="status" className="client-message">{message}</p>}
    {!saved && ['submission_expired', 'submission_invalid'].includes(errorCode) && <button onClick={startAnother}>Start a new submission</button>}
    {['portal_configuration_error', 'portal_setup_required'].includes(errorCode) && <button onClick={() => location.reload()}>Retry portal</button>}
    {!shop ? (errorCode === 'portal_disabled' ? <h2>Upload link unavailable</h2> : !error && <p role="status">Checking upload portal…</p>) : saved ? <section className="client-card portal-receipt">
      <h2>Resume your draft?</h2>
      <p>{saved.reference || 'Untitled project'} · Available until {new Date(saved.expiry).toLocaleString()}</p>
      <button disabled={busy} onClick={() => run(resume,'resume')}>{busy ? 'Restoring artwork…' : 'Resume draft'}</button>
      <button className="secondary" disabled={busy} onClick={startAnother}>Start a new submission</button>
    </section> : job?.confirmed_at ? <section className="client-card portal-receipt" aria-label="Submission received">
      <div className="client-success-heading"><span className="client-success-mark" aria-hidden="true">✓</span><h2>Gang sheet submitted</h2></div>
      <h3>{job.reference}</h3>
      <p className="portal-ticket">Job #{job.id.slice(0,8).toUpperCase()} · Received {new Date(job.confirmed_at).toLocaleString()}</p><p className="client-profile-badge">{job.profile_name || uploadProfile?.name} · {machineLabel(job.machine || uploadProfile?.machine)}</p>
      <p>The shop received your print layout. Your confirmed sizes and quantities are locked.</p>
      <p>Preview summary: {job.assets.length} {job.assets.length === 1 ? 'design' : 'designs'} · {job.quantity} {job.quantity === 1 ? 'piece' : 'pieces'} · {Number(job.meters).toFixed(3)} m</p>
      <DesignSummary job={job} />
      <p className="client-muted">Save this receipt for your records. Files expire at {new Date(job.expires_at).toLocaleString()}.</p>
      <button className="secondary" onClick={() => window.print()}>Print / Save receipt</button>
      {finished ? <p role="status">All done. You can close this page.</p> : <button type="button" className="secondary" onClick={() => setFinished(true)}>Done</button>}
      <button type="button" onClick={startAnother}>Create another gang sheet</button>
    </section> : expired ? <section className="client-card"><h2>Draft expired</h2><p>The two-hour upload window ended.</p><button onClick={startAnother}>Start a new submission</button></section> :
    <div className="client-columns portal-columns">
      <section className="client-card portal-form">
        <h2>Project details</h2>
        {uploadProfile.instructions && <p className="portal-instructions">{uploadProfile.instructions}</p>}
        <label>Project / Client Name *<input required placeholder="Example: Mika – Team uniforms" value={reference} maxLength={120} disabled={busy}
          aria-invalid={touched && invalidReference} aria-describedby={touched && invalidReference ? 'client-project-error' : undefined}
          onBlur={() => setTouched(true)} onChange={e => { setReference(e.target.value); setDirty(true); }} /></label>
        {touched && invalidReference && <span id="client-project-error" className="client-project-error">Enter a project or client name.</span>}
        <details className="portal-extra">
          <summary>Contact & special instructions (optional)</summary>
          <label>Phone, email or Messenger<input value={contact} maxLength={120} disabled={busy} onChange={e => { setContact(e.target.value); setDirty(true); }} /></label>
          <label>Notes for the shop<textarea rows={3} maxLength={500} disabled={busy} value={notes} onChange={e => { setNotes(e.target.value); setDirty(true); }} /></label>
        </details>
        <label className="client-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(Array.from(e.dataTransfer.files)); }}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>
          <strong>Choose PNG files</strong>
          <span>or drop artwork here · {limits.maxFileMiB} MiB each</span>
          <input ref={fileInput} type="file" aria-label="Upload designs" accept="image/png,.png" multiple disabled={busy || !shop}
            onChange={e => { upload(Array.from(e.target.files)); e.target.value = ''; }} />
        </label>
        <div className="portal-count"><b>{assets.length} / {limits.maxFiles} designs</b><span>{pieces} / {limits.maxPieces} pieces</span></div>
        <p className="client-muted">Static 8-bit PNG · {(remainingUploadBytes / 1048576).toFixed(1)} of {limits.maxTotalMiB} MiB remaining</p>
        {hasUploadsInFlight && <progress aria-label="Files processed" max={Object.keys(uploads).length} value={Object.values(uploads).filter(e => !activeUploadStates.has(e.state)).length} />}
        <p className="client-muted">{!canSave ? 'Draft recovery unavailable. Keep this page open.' : job ?
          'Draft saved in this tab until ' + new Date(job.expires_at).toLocaleTimeString() : 'Drafts last 2 hours from your first upload.'}</p>
        {assets.length > 1 && <details className="portal-extra"><summary>Set width or quantity for all designs</summary>
          <form className="portal-bulk" onSubmit={applyAll}>
            <label>Width (in)<input type="number" min="0.001" max="120" step="any" name="width" placeholder="Keep" /></label>
            <label>Qty each<input type="number" min="1" max="500" name="qty" placeholder="Keep" /></label>
            <button className="secondary" disabled={busy || hasUploadsInFlight}>Apply to all</button>
          </form><small>Applying width restores each design’s original proportions.</small>
        </details>}
        {[...(job?.assets || []).map((asset) => ({ asset, entry: uploadByAsset[asset.id] })), ...pendingEntries.map((entry) => ({ entry }))].map(({ asset, entry }) => {
          const id = asset?.id || entry.id, name = asset?.name || entry.name, state = entry?.state || 'Ready', ready = Boolean(asset) && state === 'Ready';
          const size = asset ? designSize(asset) : null;
          return <div className="client-file" key={id} data-upload-state={state.toLowerCase().replaceAll(' ', '-')}>
            <div className="client-file-info">
              {/* Browser object URLs preserve the exact uploaded PNG bytes. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {entry?.url && <img className="client-file-thumbnail" src={urls[asset?.id] || entry?.url} alt="" decoding="async" />}
              <div className="client-file-copy"><span className="client-file-name" title={name}>{name}</span><span className={`client-upload-state ${state === 'Failed' ? 'failed' : ready ? 'ready' : 'active'}`} role="status">{state === 'Failed' ? (entry.file ? 'Failed — Retry' : 'Interrupted') : state}</span>{entry?.error && <small className="client-file-error">{entry.error}</small>}</div>
            </div>
            {ready ? <>
              <DesignFields asset={asset} size={size} quantity={quantities[id] ?? 1} disabled={busy}
                changeSize={changeSize} changeQuantity={changeQuantity}
                canDuplicate={Boolean(entry?.file) && Object.keys(uploads).length < limits.maxFiles && asset.bytes <= remainingUploadBytes}
                duplicate={() => {
                  const baseName = name.replace(/\.png$/i,'').slice(0,95);
                  let index = 2;
                  while (assets.some(a => a.name === baseName + ' (' + index + ').png')) index++;
                  upload([new File([entry.file], baseName + ' (' + index + ').png', { type:'image/png' })]);
                }} />
              <button type="button" className="client-file-remove secondary" disabled={busy || hasUploadsInFlight}
                aria-label={'Remove ' + name} onClick={() => removeUpload(entry)}>×</button>
            </> : state === 'Failed' ? <div className="client-file-actions">
              {entry.file && <button type="button" className="secondary" disabled={busy || hasUploadsInFlight} onClick={() => retryUpload(entry.id)}>Retry</button>}
              <button type="button" className="client-file-remove secondary" disabled={busy || hasUploadsInFlight} aria-label={'Remove ' + name} onClick={() => removeUpload(entry)}>×</button>
            </div> : <span className="client-upload-indicator" aria-label={name + ': ' + state} />}
          </div>;
        })}
        {invalidSizes && <p role="alert" className="client-error">Enter a positive width and height up to 120 inches for each design.</p>}
        {pieces > limits.maxPieces && <p role="alert" className="client-error">Reduce the total to {limits.maxPieces} pieces or fewer.</p>}
        {failed && <p className="client-error" role="alert">Retry or remove failed designs to continue.</p>}
        {(assets.length > 0 || pendingEntries.length > 0) && <div className="portal-actions">
          {invalidReference && assets.length > 0 && <small>Add a project or client name to continue.</small>}
          <div className="client-upload-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>Add more design</button>
            <button disabled={cannotPreview} onClick={generatePreview}>{hasUploadsInFlight ? 'Waiting for uploads…' : operation === 'preview' || previewBusy ? 'Preparing print layout…' : 'Generate Print Preview'}</button>
          </div>
        </div>}
      </section>
      <section ref={reviewPanel} className="client-card client-preview-card" aria-busy={busy || previewBusy}>
        <h2>{reviewing ? 'Review your layout' : 'Print layout estimate'}</h2>
        {operation === 'preview' && <PrintLayoutLoading stage="Calculating print layout…" />}
        {reviewing && operation !== 'preview' ? <>
          <div className="portal-count"><strong>{job.quantity} {job.quantity === 1 ? 'piece' : 'pieces'} · {Number(job.meters).toFixed(3)} m</strong>
            <span>{job.manifest.mediaMode === 'continuous' ? 'Continuous roll' : job.manifest.sheets.length + (job.manifest.sheets.length === 1 ? ' sheet' : ' sheets')}</span>
          </div>
          {finalOutputWarning && <p className="portal-warning">Final output needs shop review: {finalOutputWarning}</p>}
          <ClientJobPreview manifest={job.manifest} assets={job.assets} urls={urls} onBusyChange={setPreviewBusy} onReadyChange={setPreviewReady} />
          <h3>{job.reference}</h3>
          <DesignSummary job={job} />
          <p className="client-muted">Check each size and quantity. Sending locks this layout for the shop.</p>
          <div className="portal-confirm">
            <button className="secondary" disabled={busy} onClick={() => { setDirty(true); page.current?.scrollTo(0,0); }}>Edit</button>
            <button disabled={cannotPreview || !previewReady || !uploadProfile.canConfirm} onClick={confirm}>{operation === 'confirm' ? 'Submitting…' : 'Confirm & Send to Shop'}</button>
          </div>
        </> : operation !== 'preview' && <div className="portal-empty">
          <svg width="102" height="120" viewBox="0 0 102 120" fill="none" aria-hidden="true">
            <rect x="21" y="11" width="72" height="106" rx="6" fill="#dcebed" transform="rotate(6 57 64)" />
            <rect x="10" y="3" width="74" height="106" rx="6" fill="white" stroke="#8ab5bd" strokeWidth="1.5"/>
            <path d="M19 13h56v86H19z" stroke="#8ab5bd" strokeDasharray="3 3"/>
            <g fill="#acd7d8"><rect x="24" y="18" width="46" height="32" rx="3"/><circle cx="34" cy="65" r="10"/><circle cx="60" cy="65" r="10"/><path d="M24 81h46v12H24z"/></g>
          </svg>
          <strong>{hasUploadsInFlight ? 'Preparing your files…' : assets.length ? 'Check your sizes and quantities' : 'Your layout will appear here'}</strong>
          <p>Generate a preview to see placement and estimated material usage before sending.</p>
          <small>For sharper prints, aim for 300 PPI at the requested size.</small>
        </div>}
      </section>
    </div>}
  </main>;
}
